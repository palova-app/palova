import { render, screen, fireEvent, act } from '@testing-library/react';
import { PushNudge, PUSH_GRANTED_EVENT } from '../../../components/notifications/PushNudge';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

// jsdom n'a ni PushManager ni service worker : `usePush` y rendrait toujours 'unsupported'
// et le composant ne s'afficherait jamais. On pilote donc les deux hooks.
const subscribe = jest.fn().mockResolvedValue(undefined);
const promptInstall = jest.fn();
let pushStatus = 'default';
let installState = 'ios-manual';
let token: string | null = 'tok';

jest.mock('../../../lib/hooks/usePush', () => ({
  usePush: () => ({ status: pushStatus, subscribe, unsubscribe: jest.fn() }),
}));
jest.mock('../../../lib/hooks/useInstallPrompt', () => ({
  useInstallPrompt: () => ({ state: installState, promptInstall }),
}));
jest.mock('../../../lib/hooks/useAuth', () => ({
  useAuth: () => ({ token, clubId: null, ready: true }),
}));

const wrap = () => render(
  <ThemeProvider><PushNudge reason="Être prévenu des réponses." /></ThemeProvider>,
);

beforeEach(() => {
  pushStatus = 'default';
  installState = 'ios-manual';
  token = 'tok';
  subscribe.mockClear();
  promptInstall.mockClear();
});

describe('PushNudge', () => {
  it('porte la raison du moment et propose « Activer »', () => {
    wrap();
    expect(screen.getByText('Être prévenu des réponses.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Activer' }));
    expect(subscribe).toHaveBeenCalledTimes(1);
  });

  it('sur iPhone non installé, propose « Installer » et ouvre le tutoriel', () => {
    pushStatus = 'ios-needs-install';
    wrap();
    expect(screen.queryByRole('button', { name: 'Activer' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Installer' }));
    expect(screen.getByRole('dialog', { name: "Installer l'application" })).toBeInTheDocument();
  });

  // ⚠️ La garde du bouton mort : une permission refusée ne se rouvre pas depuis la page.
  it('ne rend RIEN quand la permission a été refusée', () => {
    pushStatus = 'denied';
    const { container } = wrap();
    expect(container).toBeEmptyDOMElement();
  });

  it('ne rend RIEN quand le push est déjà activé', () => {
    pushStatus = 'granted';
    const { container } = wrap();
    expect(container).toBeEmptyDOMElement();
  });

  it('ne rend RIEN pour un visiteur non connecté', () => {
    token = null;
    const { container } = wrap();
    expect(container).toBeEmptyDOMElement();
  });

  it('s’éteint quand une AUTRE instance annonce la permission obtenue', () => {
    wrap();
    expect(screen.getByRole('button', { name: 'Activer' })).toBeInTheDocument();
    act(() => { window.dispatchEvent(new Event(PUSH_GRANTED_EVENT)); });
    expect(screen.queryByRole('button', { name: 'Activer' })).toBeNull();
  });

  it('annonce aux autres instances dès que SON statut passe à « activé »', () => {
    pushStatus = 'granted';
    const heard = jest.fn();
    window.addEventListener(PUSH_GRANTED_EVENT, heard);
    wrap();
    expect(heard).toHaveBeenCalled();
    window.removeEventListener(PUSH_GRANTED_EVENT, heard);
  });
});
