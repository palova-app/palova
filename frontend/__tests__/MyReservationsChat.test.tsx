import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import MyReservationsPage from '../app/me/reservations/page';
import { ThemeProvider } from '../lib/theme/ThemeProvider';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  usePathname: () => '/me/reservations',
}));
jest.mock('../lib/hooks/useAuth', () => ({
  useAuth: () => ({ token: 'abc', ready: true, clubId: null }),
  logout: jest.fn(),
}));
jest.mock('../components/layout/ClubNav', () => ({ ClubNav: () => <div data-testid="nav" /> }));
jest.mock('../lib/club/ClubProvider', () => ({
  useClub: () => ({ slug: 'padel-arena', club: { name: 'Padel Arena' } }),
}));
jest.mock('../lib/api', () => ({
  assetUrl: (p: string | null) => p,
  chatStreamUrl: () => 'http://x/stream',
  api: {
    getMyReservations: jest.fn(),
    // La page lit l'identité du viewer (chat : mes bulles, droit de modération).
    getMyProfile: jest.fn().mockResolvedValue({ id: 'me' }),
    getMyTournaments: jest.fn().mockResolvedValue([]),
    getMyEvents: jest.fn().mockResolvedValue([]),
    getMyLessons: jest.fn().mockResolvedValue([]),
    cancelReservation: jest.fn(),
    getMyMatches: jest.fn().mockResolvedValue([]),
    getMyQuotaStatus: jest.fn().mockResolvedValue(null),
    getChatMessages: jest.fn().mockResolvedValue({
      messages: [], canWrite: true, canModerate: false, resourceName: 'Court 1', startTime: new Date().toISOString(), timezone: 'Europe/Paris',
    }),
    postChatMessage: jest.fn(),
    deleteChatMessage: jest.fn(),
    markInboxRead: jest.fn().mockResolvedValue({ ok: true }),
  },
}));
import { api } from '../lib/api';
const mocked = api as jest.Mocked<typeof api>;

// EventSource n'existe pas en jsdom : stub minimal (requis par OpenMatchChatSheet).
beforeAll(() => {
  (global as any).EventSource = class { onmessage: ((e: any) => void) | null = null; onerror: ((e: any) => void) | null = null; close() {} };
});

const start = (() => { const d = new Date(Date.now() + 24 * 3600e3); d.setUTCHours(12, 0, 0, 0); return d; })();

const reservation = {
  id: 'res-1',
  startTime: start.toISOString(),
  endTime: new Date(start.getTime() + 3600e3).toISOString(),
  status: 'CONFIRMED',
  totalPrice: '25.00',
  visibility: 'PUBLIC',
  capacity: 4,
  participants: [
    { id: 'p1', userId: 'u-org', isOrganizer: true, firstName: 'Emil', lastName: 'N', avatarUrl: null },
  ],
  resource: { id: 'court-1', name: 'Court 1', sport: { key: 'padel', name: 'Padel' }, club: { name: 'Padel Arena', slug: 'padel-arena', timezone: 'Europe/Paris' } },
};

describe('Mes réservations — chat de partie ouverte', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mocked.getMyReservations.mockResolvedValue([reservation] as never);
    mocked.getMyTournaments.mockResolvedValue([] as never);
    mocked.getMyEvents.mockResolvedValue([] as never);
    mocked.getChatMessages.mockResolvedValue({
      messages: [], canWrite: true, canModerate: false, resourceName: 'Court 1', startTime: new Date().toISOString(), timezone: 'Europe/Paris',
    } as never);
  });

  it('« Discuter » sur la carte d\'une partie ouverte (onglet À venir) ouvre la vraie feuille de chat', async () => {
    render(<ThemeProvider><MyReservationsPage /></ThemeProvider>);
    fireEvent.click(await screen.findByText(/À venir/));
    fireEvent.click(await screen.findByRole('button', { name: /Discuter/ }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await waitFor(() => expect(mocked.getChatMessages).toHaveBeenCalledWith('padel-arena', 'res-1', 'abc'));
  });

  // ⚠️ « Discuter » suivait `!past` : une fois la partie jouée, la carte n'offrait plus rien
  // alors que le serveur sert le fil et que l'email de chat invite explicitement à débriefer.
  // Le lien de cet email était la seule porte restante.
  it('« Discuter » reste offert sur une partie DÉJÀ JOUÉE (le débrief d’après match)', async () => {
    const pastStart = new Date(Date.now() - 48 * 3600e3);
    mocked.getMyReservations.mockResolvedValue([{
      ...reservation,
      startTime: pastStart.toISOString(),
      endTime: new Date(pastStart.getTime() + 3600e3).toISOString(),
    }] as never);

    render(<ThemeProvider><MyReservationsPage /></ThemeProvider>);
    fireEvent.click(await screen.findByText(/Passées/));

    fireEvent.click(await screen.findByRole('button', { name: /Discuter/ }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });
});
