import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import MyReservationsPage from '../app/me/reservations/page';
import { ThemeProvider } from '../lib/theme/ThemeProvider';

/**
 * Régression vécue, signalée par Emil le 2026-08-16 : « sur l'agenda, quand on passe une partie
 * de ouverte en privée, ça recharge toute la page ».
 *
 * Ce n'était pas un rechargement — c'était pire à diagnostiquer : le `onPlayersChanged` des cartes
 * d'agenda appelait le `load` COMPLET de la page, qui allume `loading`. Or `loading` remplace la
 * liste entière (et, en vue Calendrier, le mois AVEC son panneau du jour) par « Chargement… », le
 * temps de QUATRE requêtes — réservations, tournois, events, cours — dont trois ne pouvaient pas
 * avoir changé. Un tap sur « Privée » blanchissait donc l'agenda pendant 4 allers-retours réseau.
 *
 * ⚠️ Ce fichier garde le RACCORD, pas les deux moitiés : il monte la vraie page, tape sur la vraie
 * carte, et mesure ce que la page redemande au serveur. Un test qui se contenterait de vérifier
 * `refreshReservations` en isolation, ou l'appel d'`onPlayersChanged` côté enfant, repasserait au
 * vert le jour où quelqu'un rebranche `load` sur ce prop.
 */

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  usePathname: () => '/me/reservations',
}));
jest.mock('../lib/hooks/useAuth', () => ({
  useAuth: () => ({ token: 'abc', ready: true, clubId: null }),
  logout: jest.fn(),
}));
jest.mock('../components/layout/ClubNav', () => ({ ClubNav: () => <div data-testid="nav" /> }));
jest.mock('../components/layout/ProfileMenu', () => ({ ProfileMenu: () => <div data-testid="profile" /> }));
jest.mock('../lib/club/ClubProvider', () => ({
  useClub: () => ({ slug: 'padel-arena', club: { name: 'Padel Arena', levelSystemEnabled: true } }),
}));
jest.mock('../lib/api', () => ({
  assetUrl: (p: string | null) => p,
  chatStreamUrl: () => 'http://x/stream',
  api: {
    getMyReservations: jest.fn(),
    getMyProfile: jest.fn().mockResolvedValue({ id: 'u-org', sex: null }),
    getMyTournaments: jest.fn().mockResolvedValue([]),
    getMyEvents: jest.fn().mockResolvedValue([]),
    getMyLessons: jest.fn().mockResolvedValue([]),
    getMyMatches: jest.fn().mockResolvedValue([]),
    getMyQuotaStatus: jest.fn().mockResolvedValue(null),
    getMyRating: jest.fn().mockResolvedValue(null),
    cancelReservation: jest.fn(),
    setReservationVisibility: jest.fn().mockResolvedValue({ id: 'res-1', visibility: 'PRIVATE' }),
  },
}));
import { api } from '../lib/api';
const mocked = api as jest.Mocked<typeof api>;

const start = (() => { const d = new Date(Date.now() + 24 * 3600e3); d.setUTCHours(12, 0, 0, 0); return d; })();

const ouverte = {
  id: 'res-1',
  startTime: start.toISOString(),
  endTime: new Date(start.getTime() + 3600e3).toISOString(),
  status: 'CONFIRMED',
  totalPrice: '25.00',
  visibility: 'PUBLIC',
  // ⚠️ Sans lui, `isReservationOwner` rend false et la carte tombe sur la branche « invité » :
  // les réglages de partie ne sont pas montés du tout, et le test cherche un bouton qui n'existe
  // pas (cf. lib/booking/reservations.ts — ne jamais lire `viewerIsOrganizer` autrement).
  viewerIsOrganizer: true,
  capacity: 4,
  participants: [
    { id: 'p1', userId: 'u-org', isOrganizer: true, firstName: 'Emil', lastName: 'N', avatarUrl: null },
  ],
  resource: { id: 'court-1', name: 'Court 1', sport: { key: 'padel', name: 'Padel' }, club: { name: 'Padel Arena', slug: 'padel-arena', timezone: 'Europe/Paris' } },
};

describe('Mes réservations — régler une partie ne recharge pas l’agenda', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mocked.getMyReservations.mockResolvedValue([ouverte] as never);
    mocked.getMyTournaments.mockResolvedValue([] as never);
    mocked.getMyEvents.mockResolvedValue([] as never);
    mocked.getMyLessons.mockResolvedValue([] as never);
  });

  const passerEnPrivee = async () => {
    render(<ThemeProvider><MyReservationsPage /></ThemeProvider>);
    fireEvent.click(await screen.findByText(/À venir/));
    fireEvent.click(await screen.findByRole('button', { name: 'Réservation privée' }));
    await waitFor(() => expect(mocked.setReservationVisibility).toHaveBeenCalledWith('res-1', 'PRIVATE', 'abc'));
  };

  it('ne redemande QUE les réservations — pas les tournois, events et cours', async () => {
    await passerEnPrivee();
    // Le montage en a demandé un de chaque ; le réglage n'en rajoute qu'un, sur les réservations.
    await waitFor(() => expect(mocked.getMyReservations).toHaveBeenCalledTimes(2));
    expect(mocked.getMyTournaments).toHaveBeenCalledTimes(1);
    expect(mocked.getMyEvents).toHaveBeenCalledTimes(1);
    expect(mocked.getMyLessons).toHaveBeenCalledTimes(1);
  });

  /**
   * ⚠️ Il faut tenir le rafraîchissement EN ATTENTE pour que cette garde ait un sens. Écrite
   * naïvement — taper, attendre, puis chercher « Chargement… » — elle passait AUSSI avec le bug :
   * sous jsdom les 4 promesses se résolvent en quelques microtâches, donc `loading` était déjà
   * redescendu à l'assertion. Le défaut ne se voit que PENDANT l'aller-retour, exactement comme
   * à l'écran.
   */
  it('ne repasse jamais l’agenda par « Chargement… » — la carte reste à l’écran', async () => {
    render(<ThemeProvider><MyReservationsPage /></ThemeProvider>);
    fireEvent.click(await screen.findByText(/À venir/));
    await screen.findByText('Court 1');

    let relacher: (v: unknown) => void = () => {};
    mocked.getMyReservations.mockReturnValueOnce(new Promise((res) => { relacher = res; }) as never);

    fireEvent.click(screen.getByRole('button', { name: 'Réservation privée' }));
    await waitFor(() => expect(mocked.getMyReservations).toHaveBeenCalledTimes(2));

    // Le rafraîchissement est en vol : c'est ICI que la page blanchissait.
    expect(screen.queryByText('Chargement…')).toBeNull();
    expect(screen.getByText('Court 1')).toBeInTheDocument();

    await act(async () => { relacher([ouverte]); });
  });

  /**
   * ⚠️ Un rafraîchissement qui échoue ne doit RIEN casser : la mutation, elle, a réussi. Poser
   * l'erreur de page remplacerait l'agenda par un bandeau, et masquerait justement la carte que
   * le joueur vient de régler.
   */
  it('un rafraîchissement en échec laisse l’agenda debout', async () => {
    render(<ThemeProvider><MyReservationsPage /></ThemeProvider>);
    fireEvent.click(await screen.findByText(/À venir/));
    mocked.getMyReservations.mockRejectedValueOnce(new Error('NETWORK'));
    fireEvent.click(await screen.findByRole('button', { name: 'Réservation privée' }));
    await waitFor(() => expect(mocked.getMyReservations).toHaveBeenCalledTimes(2));
    expect(screen.getByText('Court 1')).toBeInTheDocument();
    expect(screen.queryByText('NETWORK')).toBeNull();
  });
});
