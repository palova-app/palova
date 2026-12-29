import { render, screen, fireEvent } from '@testing-library/react';
import { ClubReserve } from '../../../components/booking/ClubReserve';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

const future = new Date(Date.now() + 3 * 3600e3).toISOString();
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
    // Fiche d'un terrain : chargée seulement à l'ouverture de la feuille.
    getResource: jest.fn().mockResolvedValue({
      id: 'court-1', name: 'Terrain 1', attributes: {}, price: '25', offPeakPrice: null,
      photoUrl: null, description: 'Terrain couvert, sol résine.', sponsor: null,
    }),
    getMyReservations: jest.fn().mockResolvedValue([]),
    getMyTournaments: jest.fn().mockResolvedValue([]),
    getMyEvents: jest.fn().mockResolvedValue([]),
    getMyLessons: jest.fn().mockResolvedValue([]),
    getInboxUnread: jest.fn().mockResolvedValue({ count: 0 }),
    // consommé par ClubNav (icône « Espace club » du header)
    getMyClubs: jest.fn().mockResolvedValue([]),
    getUnreadCount: jest.fn().mockResolvedValue({ count: 0 }),
    getNotifications: jest.fn().mockResolvedValue({ items: [], nextCursor: null }),
    markNotificationRead: jest.fn().mockResolvedValue({ ok: true }),
    markAllNotificationsRead: jest.fn().mockResolvedValue({ ok: true }),
  },
}));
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
  slots: [{ startTime: future, endTime: future, available: true, price: '25', offPeak: false }],
}];

describe('ClubReserve — bascule de vue', () => {
  beforeEach(() => {
    document.cookie = 'pv_auth=1; path=/';
    localStorage.clear();
    mocked.getClubAvailability.mockResolvedValue(availability as never);
  });
  afterEach(() => { document.cookie = 'pv_auth=; max-age=0; path=/'; });

  it('bascule en vue grille, persiste le choix, et rend une cellule cliquable', async () => {
    render(<ThemeProvider><ClubReserve club={club} /></ThemeProvider>);
    // Vue cartes par défaut : le chip horaire est là.
    await screen.findByText(fmt(future));
    // Bascule en grille.
    fireEvent.click(screen.getByLabelText('Vue grille'));
    // La cellule de grille (aria-label « Terrain 1 <heure> ») est présente.
    expect(await screen.findByLabelText(new RegExp(`Terrain 1 ${fmt(future)}`))).toBeInTheDocument();
    // Le choix est persisté.
    expect(localStorage.getItem('palova:reserve-view:c1')).toBe('grid');
  });

  it('restaure la vue grille mémorisée au montage', async () => {
    localStorage.setItem('palova:reserve-view:c1', 'grid');
    render(<ThemeProvider><ClubReserve club={club} /></ThemeProvider>);
    expect(await screen.findByLabelText(new RegExp(`Terrain 1 ${fmt(future)}`))).toBeInTheDocument();
  });

  // Le raccord, pas les deux moitiés : la vue cartes doit NOMMER l'accès à la fiche
  // (« Fiche »), et ce geste doit ouvrir la feuille du terrain.
  it('vue cartes : un terrain qui a une fiche porte un accès nommé, qui ouvre la feuille', async () => {
    mocked.getClubAvailability.mockResolvedValue([{
      ...availability[0],
      resource: { ...availability[0].resource, hasProfile: true },
    }] as never);
    render(<ThemeProvider><ClubReserve club={club} /></ThemeProvider>);
    const b = await screen.findByRole('button', { name: 'Voir la fiche de Terrain 1' });
    expect(b).toHaveTextContent('Fiche');
    fireEvent.click(b);
    expect(await screen.findByRole('dialog', { name: /^Fiche/ })).toBeInTheDocument();
    expect(await screen.findByText('Terrain couvert, sol résine.')).toBeInTheDocument();
  });

  it('vue cartes : un terrain sans fiche n\'offre aucun accès', async () => {
    render(<ThemeProvider><ClubReserve club={club} /></ThemeProvider>);
    await screen.findByText(fmt(future));
    expect(screen.queryByRole('button', { name: /Voir la fiche de/ })).toBeNull();
  });
});
