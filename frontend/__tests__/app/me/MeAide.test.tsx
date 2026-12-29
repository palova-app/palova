import { render, screen } from '@testing-library/react';
import MeAidePage from '../../../app/me/aide/page';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }) }));
jest.mock('../../../lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 't', ready: true }), logout: jest.fn() }));
jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => ({ slug: 'demo', club: { id: 'c1', name: 'Club' } }) }));
jest.mock('../../../components/layout/ClubNav', () => ({ ClubNav: () => null }));
jest.mock('../../../components/layout/ProfileMenu', () => ({ ProfileMenu: () => null }));
jest.mock('../../../components/ui/Markdown', () => ({ Markdown: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

const renderPage = () => render(<ThemeProvider><MeAidePage /></ThemeProvider>);

afterEach(() => window.history.replaceState(null, '', '/'));

it('affiche le centre d’aide', () => {
  renderPage();
  expect(screen.getByRole('heading', { name: 'Aide' })).toBeInTheDocument();
  expect(screen.getByLabelText('Rechercher dans l’aide')).toBeInTheDocument();
});

it('pré-filtre sur le coach depuis ?role=coach', () => {
  window.history.replaceState(null, '', '/me/aide?role=coach');
  renderPage();
  expect(screen.getByRole('button', { name: 'Coach' })).toHaveAttribute('aria-pressed', 'true');
});

it('pré-filtre sur le J/A depuis ?role=referee', () => {
  window.history.replaceState(null, '', '/me/aide?role=referee');
  renderPage();
  expect(screen.getByRole('button', { name: 'Juge-arbitre' })).toHaveAttribute('aria-pressed', 'true');
});
