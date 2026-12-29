import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import MyReservationsPage from '../app/me/reservations/page';
import { ThemeProvider } from '../lib/theme/ThemeProvider';
import { dayKeyInTz } from '../lib/agenda/calendar';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, replace: jest.fn(), back: jest.fn() }),
  usePathname: () => '/me/reservations',
}));
const pushMock = jest.fn();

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
  api: {
    getMyReservations: jest.fn(),
    // La page lit l'identité du viewer (chat : mes bulles, droit de modération).
    getMyProfile: jest.fn().mockResolvedValue({ id: 'me' }),
    getMyTournaments: jest.fn(),
    getMyEvents: jest.fn(),
    getMyLessons: jest.fn().mockResolvedValue([]),
    cancelReservation: jest.fn(),
    getMyMatches: jest.fn().mockResolvedValue([]),
    recordMatchResult: jest.fn(),
    getMyQuotaStatus: jest.fn().mockResolvedValue(null),
  },
}));
import { api } from '../lib/api';
const mocked = api as jest.Mocked<typeof api>;

// Demain midi UTC : déterministe et toujours « à venir ».
const start = (() => { const d = new Date(Date.now() + 24 * 3600e3); d.setUTCHours(12, 0, 0, 0); return d; })();
const dayKey = dayKeyInTz(start.toISOString(), 'Europe/Paris');

const reservation = {
  id: 'res-1',
  startTime: start.toISOString(),
  endTime: new Date(start.getTime() + 3600e3).toISOString(),
  status: 'CONFIRMED',
  totalPrice: '25.00',
  viewerIsOrganizer: true,
  resource: { id: 'court-1', name: 'Court 1', club: { name: 'Padel Arena', slug: 'padel-arena', timezone: 'Europe/Paris' } },
};

describe('Mes réservations — onglet Calendrier', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    pushMock.mockReset();
    mocked.getMyLessons.mockResolvedValue([] as never);
    mocked.getMyReservations.mockResolvedValue([reservation] as never);
    mocked.getMyTournaments.mockResolvedValue([] as never);
    mocked.getMyEvents.mockResolvedValue([] as never);
  });

  it('Calendrier est l’onglet par défaut et apparaît en premier', async () => {
    const { container } = render(<ThemeProvider><MyReservationsPage /></ThemeProvider>);
    // Par défaut (sans cliquer), la grille du mois est affichée une fois le chargement fini.
    await waitFor(() => expect(container.querySelector(`[data-day-key="${dayKey}"]`)).toBeInTheDocument());
    // L'onglet Calendrier précède « À venir » dans le Segmented.
    const calendarTab = screen.getByText('Calendrier');
    const upcomingTab = screen.getByText(/À venir/);
    expect(calendarTab.compareDocumentPosition(upcomingTab) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('affiche la grille du mois avec la pastille de la réservation', async () => {
    const { container } = render(<ThemeProvider><MyReservationsPage /></ThemeProvider>);
    fireEvent.click(await screen.findByText('Calendrier'));
    const cell = container.querySelector(`[data-day-key="${dayKey}"]`)!;
    expect(cell).toBeInTheDocument();
    expect(cell.querySelector('[data-marker="reservation"]')).toBeInTheDocument();
  });

  it('clic sur le jour → carte de la résa ; « Annuler » ouvre le ConfirmDialog existant', async () => {
    const { container } = render(<ThemeProvider><MyReservationsPage /></ThemeProvider>);
    fireEvent.click(await screen.findByText('Calendrier'));
    fireEvent.click(container.querySelector(`[data-day-key="${dayKey}"]`)!);
    expect(await screen.findByText('Court 1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(await screen.findByText('Annuler la réservation ?')).toBeInTheDocument();
  });

  it('ne propose plus « Déplacer » sur la carte du jour', async () => {
    const { container } = render(<ThemeProvider><MyReservationsPage /></ThemeProvider>);
    fireEvent.click(await screen.findByText('Calendrier'));
    fireEvent.click(container.querySelector(`[data-day-key="${dayKey}"]`)!);
    expect(await screen.findByText('Court 1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Déplacer' })).toBeNull();
  });
});


describe('Mes réservations — erreurs de chargement', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mocked.getMyReservations.mockResolvedValue([reservation] as never);
    mocked.getMyTournaments.mockResolvedValue([] as never);
    mocked.getMyEvents.mockResolvedValue([] as never);
    mocked.getMyLessons.mockResolvedValue([] as never);
  });

  it('conserve les réservations lors d’une panne des cours et permet de réessayer', async () => {
    mocked.getMyLessons.mockRejectedValueOnce(new Error('indisponible'));
    render(<ThemeProvider><MyReservationsPage /></ThemeProvider>);
    expect(await screen.findByRole('alert')).toHaveTextContent('cours');
    fireEvent.click(screen.getByText(/À venir/));
    expect(await screen.findByText('Court 1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.getByText('Court 1')).toBeInTheDocument();
    expect(mocked.getMyLessons).toHaveBeenCalledTimes(2);
  });

  it('signale toutes les catégories en panne sans annoncer un agenda vide', async () => {
    mocked.getMyReservations.mockRejectedValue(new Error('indisponible'));
    mocked.getMyTournaments.mockRejectedValue(new Error('indisponible'));
    mocked.getMyEvents.mockRejectedValue(new Error('indisponible'));
    mocked.getMyLessons.mockRejectedValue(new Error('indisponible'));
    render(<ThemeProvider><MyReservationsPage /></ThemeProvider>);
    expect(await screen.findByRole('alert')).toHaveTextContent('réservations, tournois, animations, cours');
    fireEvent.click(screen.getByText(/À venir/));
    expect(screen.queryByText('Rien à venir.')).not.toBeInTheDocument();
    expect(screen.getByText(/ne permettent pas de confirmer/)).toBeInTheDocument();
  });

  it('garde les données précédentes quand une nouvelle tentative échoue', async () => {
    mocked.getMyLessons.mockRejectedValue(new Error('indisponible'));
    render(<ThemeProvider><MyReservationsPage /></ThemeProvider>);
    await screen.findByRole('alert');
    fireEvent.click(screen.getByText(/À venir/));
    expect(await screen.findByText('Court 1')).toBeInTheDocument();
    mocked.getMyReservations.mockRejectedValue(new Error('indisponible'));
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('réservations, cours'));
    expect(await screen.findByText('Court 1')).toBeInTheDocument();
  });
  it('laisse la réservation visible pendant une nouvelle tentative lente', async () => {
    mocked.getMyLessons.mockRejectedValueOnce(new Error('indisponible'));
    render(<ThemeProvider><MyReservationsPage /></ThemeProvider>);
    await screen.findByRole('alert');
    fireEvent.click(screen.getByText(/À venir/));
    expect(await screen.findByText('Court 1')).toBeVisible();
    let finish!: (items: never[]) => void;
    mocked.getMyLessons.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    await waitFor(() => expect(mocked.getMyLessons).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('button', { name: 'Actualisation…' })).toBeDisabled();
    expect(screen.getByText('Court 1')).toBeVisible();
    finish([]);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(screen.getByText('Court 1')).toBeVisible();
  });
});
