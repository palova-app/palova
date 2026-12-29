import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ClubReserve } from '../../../components/booking/ClubReserve';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

// ⚠️ Horloge FIGÉE, et créneau le JOUR MÊME.
//
// `ClubReserve` ouvre sur le jour courant du club (`todayISO`, dans son fuseau), et
// n'affiche que les créneaux de ce jour-là. Le créneau était posé au LENDEMAIN midi UTC : la
// grille ne rendait donc aucun bouton, `findSlotButton()` tombait sur le « 00h00 » du compte à
// rebours d'ouverture, et les trois tests échouaient — sans que rien de tout ça ne dise quoi que
// ce soit du produit. Poser simplement le créneau « dans 2 h » ne suffit pas : passé 22 h UTC,
// ça bascule au lendemain et le test redevient rouge une fois par jour.
//
// ⚠️ `advanceTimers: true` fige `Date` MAIS laisse les timers réels tourner : sans ça, les
// `findBy*` de React Testing Library, qui attendent sur des timers, n'aboutissent jamais.
// ⚠️ Le rétablissement appartient au cycle (`afterAll`), jamais au corps d'un test : un test
// qui meurt avant sa dernière ligne laisserait les faux timers fuir sur tout le fichier.
const NOW = new Date('2026-06-16T08:00:00.000Z');   // un mardi, hors changement d'heure
const start = '2026-06-16T14:00:00.000Z';           // même jour UTC, six heures plus tard

const push = jest.fn();
jest.mock('next/navigation', () => ({
  usePathname: () => '/reserver',
  useRouter: () => ({ push: (...a: unknown[]) => push(...a), replace: jest.fn(), back: jest.fn() }),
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
    listMySlotAlerts: jest.fn().mockResolvedValue([]),
    getMyQuotaStatus: jest.fn().mockResolvedValue(null),
    getMyProfile: jest.fn().mockResolvedValue(null),
    getMyRating: jest.fn().mockResolvedValue(null),
    getClubAvailability: jest.fn(),
    getMyReservations: jest.fn().mockResolvedValue([]),
    getMyTournaments: jest.fn().mockResolvedValue([]),
    getMyEvents: jest.fn().mockResolvedValue([]),
    getMyLessons: jest.fn().mockResolvedValue([]),
    getInboxUnread: jest.fn().mockResolvedValue({ count: 0 }),
    getMyClubs: jest.fn().mockResolvedValue([]),
    getUnreadCount: jest.fn().mockResolvedValue({ count: 0 }),
    getNotifications: jest.fn().mockResolvedValue({ items: [], nextCursor: null }),
    markNotificationRead: jest.fn().mockResolvedValue({ ok: true }),
    markAllNotificationsRead: jest.fn().mockResolvedValue({ ok: true }),
  },
}));
beforeAll(() => {
  (global as any).EventSource = class { onmessage: ((e: any) => void) | null = null; close() {} };
  jest.useFakeTimers({ advanceTimers: true, now: NOW });
});
afterAll(() => { jest.useRealTimers(); });
import { api } from '../../../lib/api';
const mocked = api as jest.Mocked<typeof api>;

const club = {
  id: 'c1', slug: 'demo', name: 'Club Démo', timezone: 'Europe/Paris', description: null,
  memberBookingDays: 7, publicBookingDays: 7,
  clubSports: [{ id: 'cs1', durationsMin: [90], sport: { defaultDurationsMin: [90], name: 'Padel', icon: null }, resources: [{ id: 'r1' }] }],
} as never;

const availability = [{
  resource: { id: 'court-1', name: 'Terrain 1', attributes: {}, price: '25', offPeakPrice: null, sport: { key: 'padel', name: 'Padel' }, clubSportId: 'cs1' },
  slots: [{ startTime: start, endTime: start, available: true, price: '25', offPeak: false }],
}];

/** Le premier créneau libre de la grille (libellé « 14h00 »…). */
const findSlotButton = async () => (await screen.findAllByText(/^\d{1,2}h\d{2}$/))[0];

// ⚠️ Le visiteur anonyme qui tape un créneau était renvoyé sur `/login` d'un coup, sans un mot
// et sans `?next=` : il perdait le créneau choisi et ne savait pas pourquoi on lui demandait un
// compte. C'est le geste n°1 du produit — et le seul qui se comportait ainsi (rejoindre une
// partie ouvre, lui, une vraie invite). Cf. `AuthPromptDialog`.
describe('ClubReserve — visiteur sans compte', () => {
  beforeEach(() => {
    push.mockClear();
    document.cookie = 'pv_auth=; max-age=0; path=/';
    window.history.pushState({}, '', '/reserver');
    mocked.getClubAvailability.mockResolvedValue(availability as never);
  });

  it('taper un créneau ouvre l’invite de compte, et ne redirige pas tout de suite', async () => {
    render(<ThemeProvider><ClubReserve club={club} /></ThemeProvider>);
    fireEvent.click(await findSlotButton());

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Réserver ce créneau');
    // Le créneau visé est rappelé dans l'invite — sans quoi le visiteur ne sait plus sur quoi
    // il vient de taper au moment où on lui demande un compte.
    expect(dialog).toHaveTextContent('Terrain 1');
    expect(dialog).toHaveTextContent(/\d{1,2}h\d{2}/);
    expect(push).not.toHaveBeenCalled();
  });

  it('à minuit passé en France, ouvre sur le nouveau jour et non sur la veille', async () => {
    jest.setSystemTime(new Date('2026-06-16T22:30:00.000Z')); // 17 juin, 0 h 30 à Paris
    try {
      mocked.getClubAvailability.mockClear();
      render(<ThemeProvider><ClubReserve club={club} /></ThemeProvider>);
      await waitFor(() => expect(mocked.getClubAvailability).toHaveBeenCalled());
      expect(JSON.stringify(mocked.getClubAvailability.mock.calls[0])).toContain('2026-06-17');
    } finally {
      jest.setSystemTime(NOW);
    }
  });

  it('« Créer un compte » ramène sur CE créneau après l’inscription', async () => {
    render(<ThemeProvider><ClubReserve club={club} /></ThemeProvider>);
    fireEvent.click(await findSlotButton());
    fireEvent.click(await screen.findByText('Créer un compte'));

    const next = encodeURIComponent(`/reserver?resource=court-1&start=${start}`);
    expect(push).toHaveBeenCalledWith(`/register?next=${next}`);
  });

  it('« J’ai déjà un compte » garde le même retour', async () => {
    render(<ThemeProvider><ClubReserve club={club} /></ThemeProvider>);
    fireEvent.click(await findSlotButton());
    fireEvent.click(await screen.findByText(/déjà un compte/));

    const next = encodeURIComponent(`/reserver?resource=court-1&start=${start}`);
    expect(push).toHaveBeenCalledWith(`/login?next=${next}`);
  });
});
