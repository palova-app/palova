import { render, screen, waitFor } from '@testing-library/react';
import SuperAdminLayout from '@/app/superadmin/layout';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';

const replace = jest.fn();
let mockToken: string | null = 'tok';
let mockPath = '/superadmin';
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  usePathname: () => mockPath,
}));
jest.mock('@/lib/club/ClubProvider', () => ({ useClub: () => ({ slug: null }) }));
jest.mock('@/lib/hooks/useAuth', () => ({ useAuth: () => ({ token: mockToken, ready: true }) }));

const platformStats = jest.fn();
const platformListReports = jest.fn();
jest.mock('@/lib/api', () => ({
  ...jest.requireActual('@/lib/api'),
  api: {
    ...jest.requireActual('@/lib/api').api,
    platformStats: (...a: unknown[]) => platformStats(...a),
    platformListReports: (...a: unknown[]) => platformListReports(...a),
  },
}));

function renderLayout() {
  return render(<ThemeProvider><SuperAdminLayout>contenu de la page</SuperAdminLayout></ThemeProvider>);
}

beforeEach(() => { jest.clearAllMocks(); mockToken = 'tok'; mockPath = '/superadmin'; });

it('pas connecté → connexion, puis retour à la page demandée', async () => {
  mockToken = null; mockPath = '/superadmin/clubs/new';
  renderLayout();
  await waitFor(() => expect(replace).toHaveBeenCalledWith('/login?next=%2Fsuperadmin%2Fclubs%2Fnew'));
});

it('403 (pas super-admin) → redirige vers l\'accueil', async () => {
  const err = Object.assign(new Error('Accès super-admin requis'), { status: 403 });
  platformStats.mockRejectedValue(err);
  renderLayout();
  await waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
});

it('panne backend (pas un 403) → message d\'erreur, sans redirection ni sonde de permission déguisée', async () => {
  platformStats.mockRejectedValue(new Error('HTTP 500'));
  renderLayout();
  await screen.findByText(/Impossible de vérifier les droits/);
  expect(replace).not.toHaveBeenCalledWith('/');
});

it('super-admin confirmé → affiche le contenu', async () => {
  platformStats.mockResolvedValue({});
  platformListReports.mockResolvedValue({ items: [] });
  renderLayout();
  expect(await screen.findByText('contenu de la page')).toBeInTheDocument();
});
