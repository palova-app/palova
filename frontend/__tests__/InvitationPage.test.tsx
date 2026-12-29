import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import InvitationPage from '@/app/invitation/page';
import { goToInviteCode } from '@/lib/access/inviteNavigate';

jest.mock('@/lib/theme/ThemeProvider', () => ({
  useTheme: () => ({ th: {
    fontUI: '', fontTitle: '', fontMono: '',
    text: '#000', textMute: '#555', textFaint: '#999', danger: '#c00',
    bg: '#fff', surface: '#fff', line: '#eee', accent: '#06c', onAccent: '#fff',
  } }),
}));

// jsdom interdit d'espionner window.location.assign — le geste vit dans lib/access/inviteNavigate.ts,
// mocké ici comme lib/session/session.ts l'est dans apiUnauthorized.test.ts.
jest.mock('@/lib/access/inviteNavigate', () => ({ goToInviteCode: jest.fn() }));

describe('Page « sur invitation »', () => {
  beforeEach(() => jest.clearAllMocks());

  it('mène à la démo ouverte et à la présentation quand on n’a pas de code', () => {
    render(<InvitationPage />);
    expect(screen.getByRole('link', { name: /visitez la démo/i })).toHaveAttribute('href', expect.stringContaining('demo.'));
    expect(screen.getByRole('link', { name: /découvrez palova/i })).toHaveAttribute('href', expect.stringContaining('/pour-les-clubs'));
  });

  it('annonce que la page est sur invitation', () => {
    render(<InvitationPage />);
    expect(screen.getByRole('heading', { name: /sur invitation/i })).toBeInTheDocument();
  });

  it('un code saisi appelle la navigation avec le code normalisé', async () => {
    render(<InvitationPage />);
    await userEvent.type(screen.getByLabelText(/votre code/i), 'k7m2qx');
    await userEvent.click(screen.getByRole('button', { name: /entrer/i }));
    expect(goToInviteCode).toHaveBeenCalledWith('K7M2QX');
  });

  it('un code mal formé affiche une erreur sans naviguer', async () => {
    render(<InvitationPage />);
    await userEvent.type(screen.getByLabelText(/votre code/i), 'zzz');
    await userEvent.click(screen.getByRole('button', { name: /entrer/i }));
    expect(goToInviteCode).not.toHaveBeenCalled();
    expect(screen.getByText(/code n’est pas valide|code n'est pas valide/i)).toBeInTheDocument();
  });

  it('propose d’écrire quand on n’a pas de code', () => {
    render(<InvitationPage />);
    expect(screen.getByRole('link', { name: /nous écrire/i })).toHaveAttribute('href', expect.stringContaining('mailto:'));
  });
});
