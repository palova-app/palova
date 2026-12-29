import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ClubReserve } from '../../../components/booking/ClubReserve';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

// Créneaux relatifs à l'instant réel → déterministe quelle que soit l'heure d'exécution :
// l'un a déjà commencé (passé), l'autre est à venir.
const past   = new Date(Date.now() - 3 * 3600e3).toISOString();
const future = new Date(Date.now() + 3 * 3600e3).toISOString();
// Même formatage que ClubReserve (heure dans le fuseau du club).
const fmt = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' })
    .format(new Date(iso)).replace(':', 'h');

jest.mock('next/navigation', () => ({
  usePathname: () => '/reserver',
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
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
    // Alertes de créneau : chargées au montage dès qu'un token est posé.
    listMySlotAlerts: jest.fn().mockResolvedValue([]),
    getMyQuotaStatus: jest.fn().mockResolvedValue(null),
    getMyProfile: jest.fn().mockResolvedValue({ firstName: 'Test', lastName: 'User', email: 'test@palova.fr', avatarUrl: null }),
    // Pastille de niveau (ProfileMenu) : appelée au montage dès que le profil est chargé.
    getMyRating: jest.fn().mockResolvedValue(null),
    getClubAvailability: jest.fn(),
    // consommés par ClubNav (badge « à venir » = réservations + tournois + events + cours)
    getMyReservations: jest.fn().mockResolvedValue([]),
    getMyTournaments: jest.fn().mockResolvedValue([]),
    getMyEvents: jest.fn().mockResolvedValue([]),
    getMyLessons: jest.fn().mockResolvedValue([]),
    // consommé par ClubNav (badge 💬 Messages du header)
    getInboxUnread: jest.fn().mockResolvedValue({ count: 0 }),
    // consommé par ClubNav (icône « Espace club » du header)
    getMyClubs: jest.fn().mockResolvedValue([]),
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
  clubSports: [{ id: 'cs1', durationsMin: [90], sport: { defaultDurationsMin: [90], name: 'Padel', icon: null }, resources: [{ id: 'r1' }] }],
} as never;

const availability = [{
  resource: { id: 'court-1', name: 'Terrain 1', attributes: {}, price: '25', offPeakPrice: null, sport: { key: 'padel', name: 'Padel' }, clubSportId: 'cs1' },
  slots: [
    { startTime: past,   endTime: past,   available: true, price: '25', offPeak: false },
    { startTime: future, endTime: future, available: true, price: '25', offPeak: false },
  ],
}];

describe('ClubReserve — créneaux déjà commencés', () => {
  beforeEach(() => {
    document.cookie = 'pv_auth=1; path=/';
    mocked.getClubAvailability.mockResolvedValue(availability as never);
  });
  afterEach(() => { document.cookie = 'pv_auth=; max-age=0; path=/'; });

  it('replie les créneaux passés derrière un chip ; le créneau à venir reste réservable', async () => {
    render(<ThemeProvider><ClubReserve club={club} /></ThemeProvider>);
    // Le créneau à venir s'affiche et reste réservable (bouton).
    const futureEl = await screen.findByText(fmt(future));
    expect(futureEl.closest('button')).not.toBeNull();
    // Le créneau passé est REPLIÉ : son heure n'est pas rendue tant qu'on n'a pas déplié.
    expect(screen.queryByText(fmt(past))).toBeNull();
    // Un chip « ‹ 1 passé » est présent ; on le déplie.
    const toggle = screen.getByLabelText('Afficher les créneaux passés');
    fireEvent.click(toggle);
    // Après dépli, l'heure passée apparaît, non réservable (pas un bouton).
    const pastEl = await screen.findByText(fmt(past));
    expect(pastEl.closest('button')).toBeNull();
    // Le chip est bidirectionnel : re-cliquer replie les créneaux passés.
    fireEvent.click(screen.getByLabelText('Masquer les créneaux passés'));
    expect(screen.queryByText(fmt(past))).toBeNull();
  });

  it("journée terminée : un seul panneau, « Voir demain » charge le lendemain, les créneaux passés restent accessibles", async () => {
    mocked.getClubAvailability.mockResolvedValue([{
      resource: availability[0].resource,
      slots: [{ startTime: past, endTime: past, available: true, price: '25', offPeak: false }],
    }] as never);
    render(<ThemeProvider><ClubReserve club={club} /></ThemeProvider>);
    expect(await screen.findByText('La journée est terminée')).toBeTruthy();
    // La fiche du terrain est remplacée par le panneau.
    expect(screen.queryByText('Terrain 1')).toBeNull();
    // « Revoir les créneaux passés » rend la liste habituelle.
    fireEvent.click(screen.getByRole('button', { name: 'Revoir les créneaux passés' }));
    expect(await screen.findByText('Terrain 1')).toBeTruthy();
    expect(screen.getAllByText(/Plus de créneaux aujourd'hui/)).not.toHaveLength(0);
  });

  it("« Voir demain » demande les disponibilités du lendemain", async () => {
    mocked.getClubAvailability.mockResolvedValue([{
      resource: availability[0].resource,
      slots: [{ startTime: past, endTime: past, available: true, price: '25', offPeak: false }],
    }] as never);
    render(<ThemeProvider><ClubReserve club={club} /></ThemeProvider>);
    const next = await screen.findByRole('button', { name: /Voir demain/ });
    mocked.getClubAvailability.mockClear();
    fireEvent.click(next);
    const today = new Date().toISOString().slice(0, 10);
    const [y, m, d] = today.split('-').map(Number);
    const tomorrow = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
    await waitFor(() => expect(JSON.stringify(mocked.getClubAvailability.mock.calls)).toContain(tomorrow));
  });
});
