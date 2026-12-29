import { render, screen, act, fireEvent, waitFor } from '@testing-library/react';
import { DashboardTodo } from '../../../components/admin/DashboardTodo';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('../../../lib/api', () => ({
  api: { getClubMatches: jest.fn(), adminListReports: jest.fn(), adminGetTournaments: jest.fn(), adminNoShowBacklog: jest.fn(), adminListPreRegistrations: jest.fn() },
}));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api } = require('../../../lib/api') as { api: Record<string, jest.Mock> };

const mount = async (props: Partial<React.ComponentProps<typeof DashboardTodo>> = {}) => {
  render(
    <ThemeProvider>
      <DashboardTodo
        clubId="c1" token="t" isAdmin outstanding="0.00" {...props}
      />
    </ThemeProvider>,
  );
  await act(async () => {});
};

describe('DashboardTodo', () => {
  it('une panne reste visible et peut être retentée sans annoncer zéro', async () => {
    api.adminListReports.mockRejectedValueOnce(new Error('Failed to fetch'));
    await mount();
    expect(screen.getByRole('alert')).toHaveTextContent('Signalements');
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });
  beforeEach(() => {
    jest.clearAllMocks();
    api.getClubMatches.mockResolvedValue([]);
    api.adminListReports.mockResolvedValue({ items: [] });
    api.adminGetTournaments.mockResolvedValue([]);
    api.adminNoShowBacklog.mockResolvedValue({ count: 0, oldestDate: null });
    api.adminListPreRegistrations.mockResolvedValue([]);
  });

  it('pré-inscriptions en attente → une ligne vers la file de la page Membres', async () => {
    api.adminListPreRegistrations.mockResolvedValue([{ status: 'PENDING' }, { status: 'PENDING' }, { status: 'ACCEPTED' }]);
    await mount();
    expect(await screen.findByText('2 pré-inscriptions à étudier')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Étudier' })).toHaveAttribute('href', '/admin/members#pre-inscriptions');
  });

  it('seulement des acceptées → pas de ligne (elles attendent le joueur, pas le club)', async () => {
    api.adminListPreRegistrations.mockResolvedValue([{ status: 'ACCEPTED' }]);
    await mount();
    expect(screen.queryByText(/pré-inscription/)).not.toBeInTheDocument();
  });

  // ⚠️ Un club sain ne doit rien voir : pas de « 0 », pas de coche verte, pas de bloc.
  it('rien à traiter → le bloc n est pas rendu du tout', async () => {
    await mount();
    expect(screen.queryByText(/À traiter/i)).not.toBeInTheDocument();
  });

  // Le montant annoncé est celui de la JOURNÉE : le lien doit demander la même période, sinon
  // la caisse (qui s'ouvre sur « À venir ») répond « Aucune réservation » dès la soirée.
  it('reste dû > 0 → une ligne vers l encaissement, sur la journée entière', async () => {
    await mount({ outstanding: '80.00' });
    expect(await screen.findByText(/À traiter/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /encaisser/i })).toHaveAttribute('href', '/admin/encaissement?periode=jour');
  });

  // Le club n'arbitre plus les désaccords de score (2026-09-22) : aucune ligne « litiges ».
  it('ne demande plus aucun litige de score', async () => {
    await mount();
    expect(api.getClubMatches).not.toHaveBeenCalled();
  });

  // ⚠️ GET /admin/moderation/reports exige ADMIN — un STAFF y prendrait un 403 en boucle.
  it('STAFF → aucun appel aux signalements', async () => {
    await mount({ isAdmin: false });
    expect(api.adminListReports).not.toHaveBeenCalled();
  });

  // ⚠️ Le « reste dû » ne parle que d'AUJOURD'HUI : sans cette ligne, une absence d'hier
  // n'apparaît nulle part et le club doit s'en souvenir seul.
  it('absences facturables → une ligne vers la journée la plus ancienne', async () => {
    api.adminNoShowBacklog.mockResolvedValue({ count: 2, oldestDate: '2026-08-21' });
    await mount();
    expect(await screen.findByText(/2 absences facturables/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Facturer/i }))
      .toHaveAttribute('href', '/admin/encaissement?periode=jour&date=2026-08-21');
  });

  // Même raison que les signalements : la route qui porte le geste exige ADMIN.
  it('STAFF → aucun appel aux absences facturables', async () => {
    await mount({ isAdmin: false });
    expect(api.adminNoShowBacklog).not.toHaveBeenCalled();
  });

  it('un appel en échec masque SA ligne, sans faire tomber les autres', async () => {
    api.getClubMatches.mockRejectedValue(new Error('boom'));
    api.adminListReports.mockResolvedValue({ items: [{ id: 'r1' }] });
    await mount();
    expect(await screen.findByText(/1 message signalé/i)).toBeInTheDocument();
    expect(screen.queryByText(/litige/i)).not.toBeInTheDocument();
  });
});
