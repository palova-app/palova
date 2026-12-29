import { render, screen, fireEvent, within } from '@testing-library/react';
import { ClubReserve } from '../../../components/booking/ClubReserve';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

// Un créneau padel « pris » (available:false) mais À VENIR → pill cliquable « être alerté ».
const future    = new Date(Date.now() + 3 * 3600e3).toISOString();
const futureEnd = new Date(Date.now() + 4.5 * 3600e3).toISOString();
// Même formatage que ClubReserve (heure dans le fuseau du club).
const fmt = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' })
    .format(new Date(iso)).replace(':', 'h');

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  usePathname: () => '/reserver',
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }),
}));
jest.mock('../../../components/booking/BookingModal', () => ({
  __esModule: true,
  default: ({ resourceId }: { resourceId: string }) => <div data-testid="booking-modal">{resourceId}</div>,
}));
jest.mock('../../../lib/api', () => ({
  assetUrl: (p: string | null) => p,
  clubAvailabilityStreamUrl: (slug: string) => `http://test/api/clubs/${slug}/availability/stream`,
  notificationsStreamUrl: () => 'http://x/stream',
  api: {
    getMyMemberships: jest.fn().mockResolvedValue([]),
    getMyClubPackages: jest.fn().mockResolvedValue([]),
    getMyCardStatus: jest.fn().mockResolvedValue({ hasCardOnFile: false }),
    getMyClubSubscriptions: jest.fn().mockResolvedValue([]),
    getMyQuotaStatus: jest.fn().mockResolvedValue(null),
    getMyProfile: jest.fn().mockResolvedValue({ firstName: 'Test', lastName: 'User', email: 'test@palova.fr', avatarUrl: null }),
    // Pastille de niveau (ProfileMenu) : appelée au montage dès que le profil est chargé.
    getMyRating: jest.fn().mockResolvedValue(null),
    getClubAvailability: jest.fn(),
    // consommé par MatchAlertSheet (soumission — non appelé ici, on ouvre juste la feuille)
    createMatchAlert: jest.fn().mockResolvedValue({ id: 'a1', windowStart: '2030-01-01T17:00:00Z', windowEnd: '2030-01-01T20:00:00Z' }),
    // alertes de CRÉNEAU : chargées au montage dès qu'un token est posé
    listMySlotAlerts: jest.fn().mockResolvedValue([]),
    createSlotAlert: jest.fn().mockResolvedValue({ id: 'sa1' }),
    deleteSlotAlert: jest.fn().mockResolvedValue({ ok: true }),
    // consommés par ClubNav (badge « à venir » = réservations + tournois + events + cours)
    getMyReservations: jest.fn().mockResolvedValue([]),
    getMyTournaments: jest.fn().mockResolvedValue([]),
    getMyEvents: jest.fn().mockResolvedValue([]),
    getMyLessons: jest.fn().mockResolvedValue([]),
    // consommé par ClubNav (badge 💬 Messages du header)
    getInboxUnread: jest.fn().mockResolvedValue({ count: 0 }),
    // consommé par ClubNav (icône « Espace club » du header)
    getMyClubs: jest.fn().mockResolvedValue([]),
    // consommés par ClubNav (onglet « Parties » — le club est padel dans ce test)
    getOpenMatches: jest.fn().mockResolvedValue([]),
    // consommés par NotificationBell (intégré dans ClubNav)
    getUnreadCount: jest.fn().mockResolvedValue({ count: 0 }),
    getNotifications: jest.fn().mockResolvedValue({ items: [], nextCursor: null }),
    markNotificationRead: jest.fn().mockResolvedValue({ ok: true }),
    markAllNotificationsRead: jest.fn().mockResolvedValue({ ok: true }),
  },
}));
// EventSource n'existe pas en jsdom : stub minimal (requis par NotificationBell).
beforeAll(() => {
  (global as any).EventSource = class { onmessage: ((e: any) => void) | null = null; close() {} };
});
import { api } from '../../../lib/api';
const mocked = api as jest.Mocked<typeof api>;

const club = {
  id: 'c1', slug: 'demo', name: 'Club Démo', timezone: 'Europe/Paris', description: null,
  memberBookingDays: 7, publicBookingDays: 7,
  clubSports: [{ id: 'cs1', durationsMin: [90], sport: { key: 'padel', defaultDurationsMin: [90], name: 'Padel', icon: null }, resources: [{ id: 'r1' }] }],
} as never;

const availability = [{
  resource: { id: 'court-1', name: 'Terrain 1', attributes: {}, price: '25', offPeakPrice: null, sport: { key: 'padel', name: 'Padel' }, clubSportId: 'cs1' },
  slots: [
    { startTime: future, endTime: futureEnd, available: false, price: '25', offPeak: false },
  ],
}];

describe('ClubReserve — alertes sur créneau pris', () => {
  beforeEach(() => {
    document.cookie = 'pv_auth=1; path=/';
    // Le pli du panneau est MÉMORISÉ (localStorage, partagé par tous les tests du fichier) :
    // sans ce nettoyage, un test qui déplie rend « replié par défaut » faux pour les suivants.
    localStorage.clear(); mockPush.mockClear();
    mocked.getClubAvailability.mockResolvedValue(availability as never);
  });
  afterEach(() => { document.cookie = 'pv_auth=; max-age=0; path=/'; });

  it('cliquer un créneau pris ouvre Mes demandes avec son horaire exact', async () => {
    render(<ThemeProvider><ClubReserve club={club} /></ThemeProvider>);
    // Le créneau pris est rendu comme un bouton d'alerte (à venir, connecté).
    const taken = await screen.findByTitle(/alerte ou liste d’attente/i);
    expect(taken.tagName).toBe('BUTTON');
    // Il affiche bien l'heure du créneau.
    expect(taken).toHaveTextContent(fmt(future));
    // Cliquer ouvre la feuille de création d'alerte de créneau (pas celle de partie).
    fireEvent.click(taken);
    const target = new URL(mockPush.mock.calls[0][0], 'http://localhost');
    expect(target.pathname).toBe('/me/demandes');
    expect(target.searchParams.get('start')).toBe(future);
    expect(target.searchParams.get('end')).toBe(futureEnd);
    expect(target.searchParams.get('sport')).toBe('padel');
  });

  it('le panneau permet de retrouver la gestion unifiée des demandes', async () => {
    render(<ThemeProvider><ClubReserve club={club} /></ThemeProvider>);
    fireEvent.click(await screen.findByRole('button', { name: /^Alertes/ }));
    expect(await screen.findByRole('link', { name: /gérer mes demandes/i })).toHaveAttribute('href', '/me/demandes');
  });

  it('le bouton « Alertes » déplie le panneau (replié par défaut)', async () => {
    render(<ThemeProvider><ClubReserve club={club} /></ThemeProvider>);
    const toggle = await screen.findByRole('button', { name: /alertes/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(await screen.findByText(/aucune alerte active/i)).toBeInTheDocument();
  });

  // ⚠️ Le geste part d'un créneau barré, panneau REPLIÉ : sans accusé de réception, la feuille
  // se refermait sur une grille inchangée — rien ne disait que l'alerte existait.
  it('créer une alerte : toast de confirmation ET panneau déplié sur la nouvelle pastille', async () => {
    const created = {
      id: 'sa9', recurring: false, windowStart: future, windowEnd: futureEnd,
      daysOfWeek: [], fromHm: null, toHm: null, endsAt: null,
    };
    mocked.createSlotAlert.mockResolvedValue(created as never);
    render(<ThemeProvider><ClubReserve club={club} /></ThemeProvider>);
    fireEvent.click(await screen.findByRole('button', { name: /^Alertes/ }));
    fireEvent.click(await screen.findByRole('button', { name: /créer une alerte/i }));
    const sheet = await screen.findByRole('dialog', { name: /alerte de créneau/i });
    expect(screen.getByRole('button', { name: /^Alertes/ })).toHaveAttribute('aria-expanded', 'true');

    // Une création pour aujourd'hui est désactivée après la fin de la fenêtre horaire.
    // Choisir demain rend ce scénario indépendant de l'heure du passage.
    const dates = within(sheet).getByRole('group', { name: 'Choisir une date' });
    fireEvent.click(within(dates).getAllByRole('button')[1]);
    mocked.listMySlotAlerts.mockResolvedValue([created] as never);
    fireEvent.click(within(sheet).getByRole('button', { name: /créer l.alerte/i }));

    expect(await screen.findByRole('status')).toHaveTextContent(/alerte créée/i);
    expect(screen.getByRole('button', { name: /^Alertes/ })).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByRole('button', { name: /supprimer l'alerte/i })).toBeInTheDocument();
  });

  it('le créneau pris est cliquable même hors padel', async () => {
    const tennis = {
      ...(club as object),
      clubSports: [{ id: 'cs1', durationsMin: [90], sport: { key: 'tennis', defaultDurationsMin: [90], name: 'Tennis', icon: null }, resources: [{ id: 'r1' }] }],
    } as never;
    render(<ThemeProvider><ClubReserve club={tennis} /></ThemeProvider>);
    expect((await screen.findByTitle(/alerte ou liste d’attente/i)).tagName).toBe('BUTTON');
  });
});
