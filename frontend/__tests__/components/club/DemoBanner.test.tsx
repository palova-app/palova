import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DemoBanner } from '@/components/club/DemoBanner';

const DEMO = { playerEmail: 'lucas.martin.00@demo.palova.fr', password: 'joueur-motdepasse' };

const setClubContext = jest.fn();
jest.mock('@/lib/session/session', () => ({ setClubContext: (...a: unknown[]) => setClubContext(...a) }));

// La navigation vit dans son propre module pour être moquable (jsdom interdit d'espionner
// `window.location.reload`/`assign`) — même motif que `lib/access/inviteNavigate.ts`.
const afterDemoLogin = jest.fn();
const openDemoManager = jest.fn();
const openDemoHome = jest.fn();
jest.mock('@/lib/access/demoNavigate', () => ({
  afterDemoLogin: () => afterDemoLogin(),
  openDemoManager: () => openDemoManager(),
  openDemoHome: () => openDemoHome(),
}));

jest.mock('@/lib/theme/ThemeProvider', () => ({
  useTheme: () => ({ th: {
    fontUI: '', fontMono: '', text: '#000', textMute: '#555', danger: '#c00',
  } }),
}));

beforeEach(() => {
  setClubContext.mockClear();
  afterDemoLogin.mockClear();
  openDemoManager.mockClear();
  openDemoHome.mockClear();
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ token: 'jeton-1' }) })) as never;
});

describe('DemoBanner', () => {
  it('ne rend rien hors d’une démonstration', () => {
    const { container } = render(<DemoBanner demo={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('nomme le compte joueur et propose de s’y connecter', () => {
    render(<DemoBanner demo={DEMO} />);
    expect(screen.getByText(/démonstration/i)).toBeInTheDocument();
    expect(screen.getByText('lucas.martin.00@demo.palova.fr')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /se connecter/i })).toBeInTheDocument();
  });

  it('n’affiche JAMAIS le mot de passe à l’écran', () => {
    // ⚠️ Le bouton s'en sert, personne n'a à le lire : un mot de passe affiché finit dans une
    // capture d'écran, et il vaut pour TOUTES les démonstrations.
    const { container } = render(<DemoBanner demo={DEMO} />);
    expect(container.textContent).not.toContain('joueur-motdepasse');
  });

  // Depuis le 2026-09-30, c'est la RÉPONSE du serveur qui pose la session (cookie HttpOnly) :
  // l'appel doit donc partir vers l'origine de la page, et la page n'écrit aucun jeton.
  it('ouvre la session au clic, sans rien demander à taper', async () => {
    render(<DemoBanner demo={DEMO} />);
    await userEvent.click(screen.getByRole('button', { name: /se connecter/i }));
    await waitFor(() => expect(setClubContext).toHaveBeenCalledWith(null));
    expect(global.fetch).toHaveBeenCalledWith('/api/auth/login', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ email: DEMO.playerEmail, password: DEMO.password }),
    }));
  });

  it('emmène le visiteur une fois la session ouverte', async () => {
    // ⚠️ Recharger en place ne suffit pas : sur /login, la page ne redirige pas un visiteur
    // déjà connecté, donc le formulaire revenait à l'identique et la démonstration paraissait
    // refuser la connexion (constaté sur demo.palova.fr le 2026-08-16).
    render(<DemoBanner demo={DEMO} />);
    await userEvent.click(screen.getByRole('button', { name: /se connecter/i }));
    await waitFor(() => expect(afterDemoLogin).toHaveBeenCalled());
  });

  it('dit quand la connexion échoue, au lieu de ne rien faire', async () => {
    global.fetch = jest.fn(async () => ({ ok: false, json: async () => ({ error: 'INVALID' }) })) as never;
    render(<DemoBanner demo={DEMO} />);
    await userEvent.click(screen.getByRole('button', { name: /se connecter/i }));
    expect(await screen.findByText(/connexion impossible/i)).toBeInTheDocument();
    expect(afterDemoLogin).not.toHaveBeenCalled();
  });
});

describe('DemoBanner — espace gérant en lecture seule', () => {
  it('ne le propose que là où il se visite', () => {
    render(<DemoBanner demo={DEMO} />);
    expect(screen.queryByRole('button', { name: /côté gérant/i })).toBeNull();
  });

  it('ouvre le back-office sans envoyer aucun mot de passe', async () => {
    render(<DemoBanner demo={{ ...DEMO, managerView: true, viewer: 'player' }} />);
    expect(screen.queryByRole('button', { name: /se connecter/i })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /côté gérant/i }));
    await waitFor(() => expect(openDemoManager).toHaveBeenCalled());
    expect(global.fetch).toHaveBeenCalledWith('/api/auth/demo-view', { method: 'POST' });
  });

  it('côté gérant : dit que rien n’est enregistré et ramène côté joueur', async () => {
    render(<DemoBanner demo={{ ...DEMO, managerView: true, viewer: 'manager' }} />);
    expect(screen.getByText(/lecture seule/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /espace gérant/i })).toHaveAttribute('href', '/admin');
    await userEvent.click(screen.getByRole('button', { name: /côté joueur/i }));
    await waitFor(() => expect(openDemoHome).toHaveBeenCalled());
  });

  it.each(['player', 'manager'] as const)('démo générale côté %s : mène à l’ouverture d’un club', (viewer) => {
    render(<DemoBanner demo={{ ...DEMO, managerView: true, viewer }} />);
    expect(screen.getByRole('link', { name: /ouvrir mon club/i })).toHaveAttribute('href', expect.stringContaining('/clubs/new'));
  });

  it('affiche le refus du serveur, quel que soit l’écran', () => {
    render(<DemoBanner demo={{ ...DEMO, managerView: true, viewer: 'manager' }} />);
    expect(screen.queryByRole('alert')).toBeNull();
    act(() => { window.dispatchEvent(new Event('palova:demo-read-only')); });
    expect(screen.getByRole('alert')).toHaveTextContent(/rien n’est enregistré/i);
  });
});
