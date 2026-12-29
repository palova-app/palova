import { renderToString } from 'react-dom/server';
import { render, screen, within } from '@testing-library/react';
import LoginPage from '../app/login/page';
import { ThemeProvider } from '../lib/theme/ThemeProvider';
import { PANEL_COPY } from '../lib/session/authShell';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock('../lib/club/ClubProvider', () => ({ useClub: () => ({ slug: null, club: null, loading: false }) }));
jest.mock('../lib/api', () => ({
  api: { resendCode: jest.fn(), getMyClubs: jest.fn() },
  assetUrl: (p: string | null) => p,
}));

describe('Page connexion (LoginPage)', () => {
  it('rend le titre, le panneau de marque, les champs et le CTA', () => {
    render(<ThemeProvider><LoginPage /></ThemeProvider>);
    expect(screen.getByRole('heading', { name: 'Bon retour.' })).toBeInTheDocument();
    expect(screen.getByText(PANEL_COPY.player.headline)).toBeInTheDocument();
    expect(screen.getByLabelText('Adresse e-mail')).toBeInTheDocument();
    expect(screen.getByLabelText('Mot de passe')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Se connecter' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mot de passe oublié ?' })).toBeInTheDocument();
  });

  it('garde le préremplissage seedé hors production (NODE_ENV=test ⇒ prérempli)', () => {
    render(<ThemeProvider><LoginPage /></ThemeProvider>);
    expect(screen.getByLabelText('Adresse e-mail')).toHaveValue('test@palova.fr');
  });
});

describe('Connexion avant hydratation', () => {
  it('empêche une saisie perdue dans le HTML serveur, puis active les champs au montage', () => {
    const html = document.createElement('div');
    html.innerHTML = renderToString(<ThemeProvider><LoginPage /></ThemeProvider>);
    expect(within(html).getByLabelText('Adresse e-mail')).toBeDisabled();
    expect(within(html).getByRole('button', { name: 'Se connecter' })).toBeDisabled();
    render(<ThemeProvider><LoginPage /></ThemeProvider>);
    expect(screen.getByLabelText('Adresse e-mail')).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Se connecter' })).toBeEnabled();
  });
});
