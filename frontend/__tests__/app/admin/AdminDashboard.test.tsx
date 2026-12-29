import { render, screen, act, within, fireEvent } from '@testing-library/react';
import AdminDashboard from '../../../app/admin/page';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { AdminRoleContext, type ClubStaffRole } from '../../../lib/admin/adminRole';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('../../../lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 't', ready: true }) }));
jest.mock('../../../lib/club/ClubProvider', () => ({
  useClub: () => ({ slug: 'demo', club: { id: 'c1', slug: 'demo', name: 'Club Démo' }, loading: false }),
}));
jest.mock('../../../lib/api', () => ({
  api: {
    adminGetTasks: jest.fn().mockResolvedValue({ items: [], total: 0, page: 0, pageSize: 50, viewerId: 'staff', team: [] }),
    adminListPreRegistrations: jest.fn().mockResolvedValue([]),
    adminGetReservations: jest.fn(),
    adminGetCaisse: jest.fn(),
    adminGetOnboardingStatus: jest.fn(),
    adminGetClub: jest.fn(),
    getClubMatches: jest.fn(),
    adminListReports: jest.fn(),
    adminNoShowBacklog: jest.fn(),
    adminGetTournaments: jest.fn(),
    adminGetOccupancyInsights: jest.fn(),
    adminGetMembersInsights: jest.fn(),
    adminGetRevenueInsights: jest.fn(),
  },
  assetUrl: (p: string | null) => p,
}));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api } = require('../../../lib/api') as { api: Record<string, jest.Mock> };

const cashDay = (collected = '0.00', totalsByMethod = {}) => ({ collected, totalsByMethod, payments: [] });
beforeEach(() => { api.adminGetCaisse.mockResolvedValue(cashDay()); });

const mount = async (role: ClubStaffRole) => {
  render(
    <ThemeProvider>
      <AdminRoleContext.Provider value={role}>
        <AdminDashboard />
      </AdminRoleContext.Provider>
    </ThemeProvider>,
  );
  await act(async () => {});
};

describe('AdminDashboard — gating par rôle', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    api.adminGetReservations.mockResolvedValue({ reservations: [], summary: { paidTotal: 0, total: 0 } });
    // Jamais résolu : on teste le MONTAGE (l'appel part ou pas), pas le rendu interne
    // (couvert par StartChecklist.test) — et la forme d'OnboardingStatus n'importe pas ici.
    api.adminGetOnboardingStatus.mockReturnValue(new Promise(() => {}));
    // LegalBanner : infos légales complètes (6 champs bloquants du socle) → jamais rendue (évite la
    // collision de rôle "status" dans les tests ci-dessous, hors sujet ici).
    api.adminGetClub.mockResolvedValue({
      stripeAccountStatus: 'ACTIVE', legalEntityName: 'X', legalForm: 'SAS', siret: '1',
      legalRepresentative: 'Cam', legalEmail: 'a@b.fr', legalPhone: '01', mediatorName: 'CM2C',
    });
    api.getClubMatches.mockResolvedValue([]);
    api.adminListReports.mockResolvedValue({ items: [] });
    api.adminNoShowBacklog.mockResolvedValue({ count: 0, oldestDate: null });
    api.adminGetTournaments.mockResolvedValue([]);
    // L'etage « Votre club » : jamais resolu ici, il a sa propre suite (GapsPanel).
    api.adminGetOccupancyInsights.mockReturnValue(new Promise(() => {}));
    api.adminGetMembersInsights.mockReturnValue(new Promise(() => {}));
    api.adminGetRevenueInsights.mockReturnValue(new Promise(() => {}));
  });

  it('STAFF : ni guide ni bannière — aucun appel onboarding-status/legal', async () => {
    await mount('STAFF');
    expect(screen.getByText('Tableau de bord')).toBeInTheDocument();
    expect(api.adminGetOnboardingStatus).not.toHaveBeenCalled();
    expect(api.adminGetClub).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument(); // pas de bannière
  });

  it('ADMIN : guide monté ; plus de bannière d’abonnement (supprimé le 2026-11-28)', async () => {
    await mount('ADMIN');
    expect(api.adminGetOnboardingStatus).toHaveBeenCalled();
    expect(screen.queryByText(/régulariser/i)).toBeNull();
  });

  it('montants du jour au format français (virgule, pas de point anglais)', async () => {
    api.adminGetCaisse.mockResolvedValue(cashDay('32.25'));
    api.adminGetReservations.mockResolvedValue({ reservations: [], summary: { paidTotal: '32.25', total: '32.25' } });
    await mount('STAFF');
    expect(await screen.findAllByText('32,25')).not.toHaveLength(0);
    expect(screen.queryByText('32.25')).not.toBeInTheDocument();
  });
});

describe('AdminDashboard — les quatre chiffres du jour', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    api.adminGetOnboardingStatus.mockReturnValue(new Promise(() => {}));
    api.adminGetClub.mockResolvedValue({});
    api.getClubMatches.mockResolvedValue([]);
    api.adminListReports.mockResolvedValue({ items: [] });
    api.adminNoShowBacklog.mockResolvedValue({ count: 0, oldestDate: null });
    api.adminGetTournaments.mockResolvedValue([]);
    // L'etage « Votre club » : jamais resolu ici, il a sa propre suite (GapsPanel).
    api.adminGetOccupancyInsights.mockReturnValue(new Promise(() => {}));
    api.adminGetMembersInsights.mockReturnValue(new Promise(() => {}));
    api.adminGetRevenueInsights.mockReturnValue(new Promise(() => {}));
  });

  beforeEach(() => { jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] }); });
  // ⚠️ Le rétablissement appartient au CYCLE : un test qui meurt avec `useRealTimers` en fin
  // de corps fait fuir les faux timers sur tout le reste du fichier (cf. BookingModal, 04/08).
  afterEach(() => { jest.useRealTimers(); });

  it('affiche le taux d occupation et le reste dû, plus de « Total du jour »', async () => {
    api.adminGetReservations.mockResolvedValue({
      reservations: [],
      summary: { paidTotal: '120.00', paid: '120.00', total: '200.00', outstanding: '80.00',
                 capacityMinutes: 1680, soldMinutes: 840 },
    });
    await mount('STAFF');

    expect(await screen.findByText('50')).toBeInTheDocument();      // 840 / 1680
    expect(screen.getByText(/Occupation/i)).toBeInTheDocument();
    expect(screen.getByText(/Reste dû/i)).toBeInTheDocument();
    // fmtAmount('80.00') → « 80 » : même convention que la tuile Encaissé, qui n'affiche
    // pas non plus de décimales sur un montant rond (cf. fmtEuros, lib/caisse/caisse.ts).
    expect(screen.getByText('80')).toBeInTheDocument();
    // ⚠️ « Total du jour » = encaissé + reste dû : une tuile pour rien.
    expect(screen.queryByText(/Total du jour/i)).not.toBeInTheDocument();
  });

  // ⚠️ Pas de « 0 % » quand le club n'ouvre pas : ce serait une journée ratée annoncée à tort.
  it('capacité nulle → pas de tuile Occupation du tout', async () => {
    api.adminGetReservations.mockResolvedValue({
      reservations: [],
      summary: { paidTotal: '0.00', paid: '0.00', total: '0.00', outstanding: '0.00',
                 capacityMinutes: 0, soldMinutes: 0 },
    });
    await mount('STAFF');

    await screen.findByText(/Encaissé/i);
    expect(screen.queryByText(/Occupation/i)).not.toBeInTheDocument();
  });

  it('compare au même jour la semaine dernière (second appel, même endpoint)', async () => {
    api.adminGetReservations.mockImplementation((_c: string, f: { date: string }) =>
      Promise.resolve(f.date === '2026-08-12'
        ? { reservations: [{ id: 'a', status: 'CONFIRMED', startTime: '2026-08-12T09:00:00Z' },
                           { id: 'b', status: 'CONFIRMED', startTime: '2026-08-12T11:00:00Z' }],
            summary: { paidTotal: '50.00', paid: '50.00', total: '50.00', outstanding: '0.00', capacityMinutes: 600, soldMinutes: 180 } }
        : { reservations: [{ id: 'z', status: 'CONFIRMED', startTime: '2026-08-05T09:00:00Z' }],
            summary: { paidTotal: '20.00', paid: '20.00', total: '20.00', outstanding: '0.00', capacityMinutes: 600, soldMinutes: 60 } }));

    jest.setSystemTime(new Date('2026-08-12T08:00:00Z'));
    await mount('STAFF');

    expect(api.adminGetReservations).toHaveBeenCalledWith('c1', { date: '2026-08-05' }, 't');
    // La variation vit dans la pastille de `StatTile` : glyphe, signe, valeur — sans la période.
    expect(await screen.findByText(/\+1$/)).toBeInTheDocument();
    // ⚠️ …et la période est écrite UNE fois sous la rangée, en clair. `StatTile` ne la met
    // que dans un `title`, donc invisible au doigt sur un téléphone — or « +1 » sans « par
    // rapport à quoi » ne veut rien dire, c'est tout l'intérêt de la comparaison.
    expect(screen.getByText(/comparées à mercredi dernier/i)).toBeInTheDocument();
  });

  it('pose l ancre data-tile de la tuile partagee sur les chiffres du jour', async () => {
    api.adminGetReservations.mockResolvedValue({
      reservations: [],
      summary: { paidTotal: '120.00', paid: '120.00', total: '200.00', outstanding: '80.00',
                 capacityMinutes: 1680, soldMinutes: 840 },
    });
    await mount('STAFF');

    // ⚠️ `data-tile` est l'ancre documentée de `StatTile` : le libellé vit dans une rangée
    // d'en-tête, donc `closest('div')` depuis le libellé ne contient PAS la valeur.
    const libelle = await screen.findByText(/Réservations du jour/i);
    expect(libelle.closest('[data-tile]')).not.toBeNull();
  });

  // ⚠️ Sans comparaison, pas de phrase de période : elle n'aurait rien à qualifier.
  it('sans ecart a montrer, la phrase de periode n apparait pas', async () => {
    api.adminGetReservations.mockResolvedValue({
      reservations: [],
      summary: { paidTotal: '0.00', paid: '0.00', total: '0.00', outstanding: '0.00',
                 capacityMinutes: 600, soldMinutes: 0 },
    });
    await mount('STAFF');

    await screen.findByText(/Encaissé/i);
    expect(screen.queryByText(/comparées à/i)).not.toBeInTheDocument();
  });

  // ⚠️ La comparaison est un confort : son échec ne doit rien retirer d'autre que les écarts.
  it('comparaison en échec → les chiffres restent, sans écart', async () => {
    api.adminGetCaisse.mockImplementation((_c: string, date: string) => date === '2026-08-12'
      ? Promise.resolve(cashDay('50.00')) : Promise.reject(new Error('comparison unavailable')));
    api.adminGetReservations.mockImplementation((_c: string, f: { date: string }) =>
      f.date === '2026-08-12'
        ? Promise.resolve({ reservations: [], summary: { paidTotal: '50.00', paid: '50.00', total: '50.00', outstanding: '0.00', capacityMinutes: 600, soldMinutes: 180 } })
        : Promise.reject(new Error('boom')));

    jest.setSystemTime(new Date('2026-08-12T08:00:00Z'));
    await mount('STAFF');

    // fmtAmount('50.00') → « 50 », même convention que le test précédent (montant rond).
    expect(await screen.findByText('50')).toBeInTheDocument();
    expect(screen.queryByText(/vs mercredi dernier/)).not.toBeInTheDocument();
    expect(screen.queryByText(/n’a pas pu être chargée|n'a pas pu être chargée/)).not.toBeInTheDocument();
  });

  it('sépare les encaissements nets du prépayé et compare la même mesure', async () => {
    jest.setSystemTime(new Date('2026-08-12T08:00:00Z'));
    api.adminGetReservations.mockResolvedValue({ reservations: [], summary: { paidTotal: '300.00', paid: '300.00', outstanding: '0.00' } });
    api.adminGetCaisse.mockImplementation((_c: string, date: string) => Promise.resolve(date === '2026-08-12'
      ? cashDay('35.00', { CHEQUE: '20.00', CLUB: '15.00', WALLET: '50.00', PACK_CREDIT: '10.00' })
      : cashDay('20.00')));
    await mount('STAFF');
    const tile = screen.getByText('Encaissé net').closest('[data-tile]')! as HTMLElement;
    expect(within(tile).getByText('35')).toBeInTheDocument();
    expect(within(tile).getByText(/\+15/)).toBeInTheDocument();
    expect(screen.getByText(/Prépayé utilisé ce jour : 60/)).toBeInTheDocument();
    expect(screen.queryByText('300')).not.toBeInTheDocument();
  });

  it('une panne caisse garde les réservations et permet de réessayer', async () => {
    api.adminGetReservations.mockResolvedValue({ reservations: [], summary: { outstanding: '15.00' } });
    api.adminGetCaisse.mockRejectedValue(new Error('cash unavailable'));
    await mount('STAFF');
    const tile = screen.getByText('Encaissé net').closest('[data-tile]')! as HTMLElement;
    expect(within(tile).getByText('—')).toBeInTheDocument();
    expect(screen.getByText('15')).toBeInTheDocument();
    api.adminGetCaisse.mockResolvedValue(cashDay('23.00'));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Réessayer les encaissements' })); });
    expect(within(tile).getByText('23')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('recharge à minuit dans le fuseau du club, avant le changement de date UTC', async () => {
    jest.setSystemTime(new Date('2026-10-17T21:59:50Z'));
    api.adminGetReservations.mockResolvedValue({ reservations: [], summary: { outstanding: '0.00' } });
    await mount('STAFF');
    expect(api.adminGetCaisse).toHaveBeenCalledWith('c1', '2026-10-17', 't');
    await act(async () => { jest.advanceTimersByTime(30_000); });
    expect(api.adminGetReservations).toHaveBeenCalledWith('c1', { date: '2026-10-18' }, 't');
    expect(api.adminGetCaisse).toHaveBeenCalledWith('c1', '2026-10-18', 't');
    expect(screen.getByText('dimanche 18 octobre 2026')).toBeInTheDocument();
  });

  it('trois raccourcis utiles, plus « Ressources »', async () => {
    api.adminGetReservations.mockResolvedValue({
      reservations: [], summary: { paidTotal: '0.00', paid: '0.00', total: '0.00', outstanding: '0.00', capacityMinutes: 600, soldMinutes: 0 },
    });
    await mount('STAFF');

    expect(await screen.findByRole('button', { name: /Encaisser/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Planning/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Nouvelle réservation/ })).toBeInTheDocument();
    // ⚠️ « Ressources » est un réglage qu'on touche une fois — il vit dans la barre de gauche.
    expect(screen.queryByRole('button', { name: /Ressources/ })).not.toBeInTheDocument();
  });

  // ⚠️ Hiérarchiser ne doit JAMAIS supprimer un accès (règle du regroupement des cartes
  // d'admin, 2026-08-04) : les trois destinations restent, seule leur hauteur change.
  it('les raccourcis vivent dans une rangee nommee, sans leurs descriptions', async () => {
    api.adminGetReservations.mockResolvedValue({
      reservations: [], summary: { paidTotal: '0.00', paid: '0.00', total: '0.00', outstanding: '0.00', capacityMinutes: 600, soldMinutes: 0 },
    });
    await mount('STAFF');

    const rangee = await screen.findByRole('group', { name: /Raccourcis/i });
    for (const nom of [/Encaisser/, /Planning/, /Nouvelle réservation/]) {
      expect(within(rangee).getByRole('button', { name: nom })).toBeInTheDocument();
    }
    // Le site public du club, en haut à droite de la page, ouvert dans un nouvel onglet.
    const site = screen.getByRole('link', { name: /Voir le site/ });
    expect(site).toHaveAttribute('href', '/');
    expect(site).toHaveAttribute('target', '_blank');
    // Les descriptions des anciennes cartes de navigation partent avec elles : trois cartes
    // hautes séparaient le comptoir de l'étage de lecture qu'on ajoute en dessous.
    expect(screen.queryByText(/Les réservations à régler aujourd/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/terrain par terrain/i)).not.toBeInTheDocument();
  });
});

describe('AdminDashboard — fil du jour', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    api.adminGetOnboardingStatus.mockReturnValue(new Promise(() => {}));
    api.adminGetClub.mockResolvedValue({});
    api.getClubMatches.mockResolvedValue([]);
    api.adminListReports.mockResolvedValue({ items: [] });
    api.adminNoShowBacklog.mockResolvedValue({ count: 0, oldestDate: null });
    api.adminGetTournaments.mockResolvedValue([]);
    // L'etage « Votre club » : jamais resolu ici, il a sa propre suite (GapsPanel).
    api.adminGetOccupancyInsights.mockReturnValue(new Promise(() => {}));
    api.adminGetMembersInsights.mockReturnValue(new Promise(() => {}));
    api.adminGetRevenueInsights.mockReturnValue(new Promise(() => {}));
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    jest.setSystemTime(new Date('2026-08-12T08:00:00Z'));
  });
  afterEach(() => { jest.useRealTimers(); });

  it('liste les trois prochaines réservations, annulées exclues', async () => {
    api.adminGetReservations.mockResolvedValue({
      reservations: [
        { id: 'a', status: 'CONFIRMED', startTime: '2026-08-12T07:00:00Z', resource: { name: 'Court 1' } },
        { id: 'b', status: 'CONFIRMED', startTime: '2026-08-12T09:00:00Z', resource: { name: 'Court 2' } },
        { id: 'c', status: 'CANCELLED', startTime: '2026-08-12T10:00:00Z', resource: { name: 'Court 3' } },
      ],
      summary: { paidTotal: '0.00', paid: '0.00', total: '0.00', outstanding: '0.00', capacityMinutes: 600, soldMinutes: 90 },
    });
    await mount('STAFF');

    expect(await screen.findByText('Court 2')).toBeInTheDocument();
    expect(screen.queryByText('Court 1')).not.toBeInTheDocument(); // déjà passée
    expect(screen.queryByText('Court 3')).not.toBeInTheDocument(); // annulée
  });

  it('journée terminée → le fil le dit, il ne disparaît pas', async () => {
    api.adminGetReservations.mockResolvedValue({
      reservations: [{ id: 'a', status: 'CONFIRMED', startTime: '2026-08-12T07:00:00Z', resource: { name: 'Court 1' } }],
      summary: { paidTotal: '0.00', paid: '0.00', total: '0.00', outstanding: '0.00', capacityMinutes: 600, soldMinutes: 60 },
    });
    await mount('STAFF');

    expect(await screen.findByText(/Plus rien aujourd/i)).toBeInTheDocument();
  });
});

// ⚠️ Le tableau de bord est le PREMIER écran du gérant : une panne y affichait « 0 réservation
// aujourd'hui », c'est-à-dire un chiffre faux, pas une absence de chiffre.
describe('AdminDashboard — échec de chargement', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    api.adminGetReservations.mockRejectedValue(new Error('boom'));
    api.adminGetOnboardingStatus.mockResolvedValue({ steps: [], done: true });
    api.adminGetClub.mockResolvedValue({});
    api.getClubMatches.mockResolvedValue([]);
    api.adminListReports.mockResolvedValue({ items: [] });
    api.adminNoShowBacklog.mockResolvedValue({ count: 0, oldestDate: null });
    api.adminGetTournaments.mockResolvedValue([]);
    // L'etage « Votre club » : jamais resolu ici, il a sa propre suite (GapsPanel).
    api.adminGetOccupancyInsights.mockReturnValue(new Promise(() => {}));
    api.adminGetMembersInsights.mockReturnValue(new Promise(() => {}));
    api.adminGetRevenueInsights.mockReturnValue(new Promise(() => {}));
  });

  it('annonce l’échec et propose de réessayer', async () => {
    await mount('OWNER');
    expect(await screen.findByText(/journée n’a pas pu être chargée|journée n'a pas pu être chargée/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Réessayer/ })).toBeInTheDocument();
  });

  it('n’affiche AUCUN chiffre de réservation — « — », jamais « 0 »', async () => {
    await mount('OWNER');
    await screen.findByText(/n’a pas pu être chargée|n'a pas pu être chargée/i);
    // Les trois tuiles sont à « — » : un 0 se lirait « journée vide ».
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(3);
  });
});
