import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AdminAccessPage from '../../../app/admin/access/page';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { AdminRoleContext, type ClubStaffRole } from '../../../lib/admin/adminRole';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn() }), usePathname: () => '/admin/access' }));
jest.mock('../../../lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 'abc', ready: true }) }));
const mockClubCtx = { slug: 'demo', club: { id: 'c1', timezone: 'Europe/Paris' }, loading: false };
jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => mockClubCtx }));
jest.mock('../../../lib/api', () => ({
  api: { adminGetAccess: jest.fn(), adminSaveAccess: jest.fn(), adminAccessAreas: jest.fn(), adminTestDoor: jest.fn(), adminRetryAccess: jest.fn() },
  assetUrl: (p: string | null) => p,
}));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api } = require('../../../lib/api') as { api: Record<string, jest.Mock> };

const settings = (over = {}) => ({
  mode: 'NONE', neopLogin: '', hasNeopPassword: false, hasStaticCode: false, defaultAreaId: null, courtAreas: {},
  courts: [{ id: 'court-1', name: 'Terrain 1' }], failures: [], ...over,
});
const areas = { areas: [{ id: '101', name: 'Entrée principale' }, { id: '102', name: 'Bâtiment B' }] };
const show = (role: ClubStaffRole = 'OWNER') => render(
  <ThemeProvider><AdminRoleContext.Provider value={role}><AdminAccessPage /></AdminRoleContext.Provider></ThemeProvider>,
);
beforeEach(() => { jest.resetAllMocks(); api.adminAccessAreas.mockResolvedValue(areas); });

it('réservée au gérant : rien n\'est chargé pour les autres', () => {
  show('ADMIN');
  expect(screen.getByText('Cette page est réservée au gérant du club.')).toBeInTheDocument();
  expect(api.adminGetAccess).not.toHaveBeenCalled();
});

it('brancher Neop : vérifier le compte, choisir la porte, enregistrer', async () => {
  api.adminGetAccess.mockResolvedValue(settings());
  api.adminSaveAccess.mockResolvedValue(settings({ mode: 'NEOP', neopLogin: 'club', hasNeopPassword: true, defaultAreaId: '101' }));
  show();
  fireEvent.click(await screen.findByLabelText(/Un code par réservation/));
  fireEvent.change(screen.getByLabelText('Identifiant'), { target: { value: 'club' } });
  fireEvent.change(screen.getByLabelText('Mot de passe'), { target: { value: 'secret' } });
  fireEvent.click(screen.getByRole('button', { name: 'Voir mes portes' }));
  fireEvent.change(await screen.findByLabelText('Pour tous les terrains'), { target: { value: '101' } });
  fireEvent.change(screen.getByLabelText('Terrain 1'), { target: { value: '102' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  expect(await screen.findByText('Enregistré.')).toBeInTheDocument();
  expect(api.adminSaveAccess).toHaveBeenCalledWith('c1', { mode: 'NEOP', neopLogin: 'club', neopPassword: 'secret', defaultAreaId: '101', courtAreas: { 'court-1': '102' } }, 'abc');
  // Une fois enregistré, le mot de passe ne reste pas dans la page.
  expect(screen.getByLabelText('Mot de passe')).toHaveValue('');
});

it('mauvais mot de passe : une phrase, pas un code', async () => {
  api.adminGetAccess.mockResolvedValue(settings({ mode: 'NEOP', neopLogin: 'club', hasNeopPassword: true, defaultAreaId: '101' }));
  api.adminTestDoor.mockRejectedValue(new Error('ACCESS_PROVIDER_AUTH'));
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Créer un code d’essai' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Neop refuse cet identifiant ou ce mot de passe.');
});

it('liste les codes en difficulté et permet de réessayer', async () => {
  const failure = { reservationId: 'r1', status: 'FAILED', attempts: 5, lastError: 'ACCESS_PROVIDER_UNREACHABLE', nextAttemptAt: null, startTime: '2026-07-01T10:00:00Z', cancelled: false, courtName: 'Terrain 1' };
  api.adminGetAccess.mockResolvedValue(settings({ mode: 'NEOP', failures: [failure] }));
  api.adminRetryAccess.mockResolvedValue(settings({ mode: 'NEOP' }));
  show();
  expect(await screen.findByText(/Neop ne répond pas/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
  await waitFor(() => expect(screen.queryByText('Codes en difficulté')).not.toBeInTheDocument());
  expect(api.adminRetryAccess).toHaveBeenCalledWith('c1', 'r1', 'abc');
});
