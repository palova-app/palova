import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { OpenMatchDetail } from '../../../components/match/OpenMatchDetail';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

jest.mock('next/navigation', () => ({
  usePathname: () => '/parties/m1',
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
}));

const club = { id: 'c1', slug: 'demo', name: 'Club Démo', timezone: 'Europe/Paris', clubSports: [{ sport: { key: 'padel' } }], levelSystemEnabled: true } as never;
jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => ({ club, loading: false, slug: 'demo' }) }));

jest.mock('../../../lib/api', () => ({
  assetUrl: (p: string | null) => p,
  notificationsStreamUrl: () => 'http://x/stream',
  chatStreamUrl: () => 'http://x/stream',
  api: {
    getMyProfile: jest.fn().mockResolvedValue({ id: 'u1', firstName: 'T', lastName: 'U', email: 't@x.fr', avatarUrl: null }),
    getMyClubs: jest.fn().mockResolvedValue([]),
    getMyRating: jest.fn().mockResolvedValue(null),
    getMyMemberships: jest.fn().mockResolvedValue([]),
    listFollowing: jest.fn().mockResolvedValue([]),
    listClubFriends: jest.fn().mockResolvedValue([]),
    getMyReservations: jest.fn().mockResolvedValue([]),
    getMyTournaments: jest.fn().mockResolvedValue([]),
    getMyEvents: jest.fn().mockResolvedValue([]),
    getMyLessons: jest.fn().mockResolvedValue([]),
    getUnreadCount: jest.fn().mockResolvedValue({ count: 0 }),
    getNotifications: jest.fn().mockResolvedValue({ items: [], nextCursor: null }),
    markNotificationRead: jest.fn().mockResolvedValue({ ok: true }),
    markAllNotificationsRead: jest.fn().mockResolvedValue({ ok: true }),
    // consommé par ClubNav (badge 💬 Messages du header)
    getInboxUnread: jest.fn().mockResolvedValue({ count: 0 }),
    // consommé par ClubNav (pastille « parties ouvertes » de l'onglet Parties)
    getOpenMatches: jest.fn().mockResolvedValue([]),
    getOpenMatch: jest.fn(),
    // consommé par OpenMatchModals dès qu'une feuille de participation s'ouvre (3ᵉ avenue de
    // règlement : les carnets prépayés du viewer). Chargement À LA DEMANDE, donc invisible tant
    // qu'un test ne clique pas « Rejoindre » — c'est ce qui a fait oublier ce mock ici alors que
    // le jumeau OpenMatches.test.tsx, qui monte le même composant, le pose depuis le début.
    getMyClubPackages: jest.fn().mockResolvedValue([]),
    setMyReservationSlot: jest.fn().mockResolvedValue({ id: 'm1' }),
  },
}));
beforeAll(() => { (global as any).EventSource = class { onmessage: any = null; onerror: any = null; close() {} }; });
import { api } from '../../../lib/api';
const mocked = api as jest.Mocked<typeof api>;

// Poignée mutable sur le club mocké (`useClub` rend TOUJOURS le même objet) : les cas
// multi-sports y reposent leurs `clubSports`, l'afterEach global les remet au padel seul.
const clubMut = club as unknown as { clubSports: { sport: { key: string; name: string } }[] };

const future = new Date(Date.now() + 48 * 3600e3).toISOString();
const match = {
  id: 'm1', resourceName: 'Terrain 1', startTime: future, endTime: future, sport: { key: 'padel', name: 'Padel' },
  maxPlayers: 4, spotsLeft: 2, full: false, viewerIsParticipant: false, viewerIsOrganizer: false,
  players: [{ userId: 'u-org', firstName: 'Org', lastName: 'A', avatarUrl: null, isOrganizer: true, team: 1 }],
  lastMessageAt: null, unreadCount: 0, messageCount: 0,
};

describe('OpenMatchDetail', () => {
  beforeEach(() => {
    document.cookie = 'pv_auth=1; path=/';
    jest.clearAllMocks();
    mocked.getMyMemberships.mockResolvedValue([{ clubId: 'c1', slug: 'demo', isSubscriber: false, status: 'ACTIVE' }] as never);
  });
  afterEach(() => {
    document.cookie = 'pv_auth=; max-age=0; path=/';
    window.history.pushState({}, '', '/parties/m1');
    clubMut.clubSports = [{ sport: { key: 'padel', name: 'Padel' } }];
  });

  // ⚠️ Le garde de CLUB ne suffit pas sur cette page non plus : dans un club padel + tennis,
  // `levelSystemEnabled` est vrai, et une partie de TENNIS affichait « Classée » et une
  // fourchette de niveau padel. Jumeau du gate par carte de /parties (`renderCard`).
  it('club mixte, partie de tennis : ni « Classée », ni fourchette de niveau', async () => {
    clubMut.clubSports = [{ sport: { key: 'padel', name: 'Padel' } }, { sport: { key: 'tennis', name: 'Tennis' } }];
    mocked.getOpenMatch.mockResolvedValue({
      ...match, sport: { key: 'tennis', name: 'Tennis' }, maxPlayers: 2, spotsLeft: 1,
      targetLevelMin: 4, targetLevelMax: 6,
    } as never);
    render(<ThemeProvider><OpenMatchDetail matchId="m1" /></ThemeProvider>);
    expect(await screen.findByText('Terrain 1')).toBeInTheDocument();
    expect(screen.queryByText('Classée')).toBeNull();
    expect(screen.queryByText(/Niveau 4/)).toBeNull();
    // Le sport, lui, se voit : le club en propose deux.
    expect(screen.getAllByText('Tennis').length).toBeGreaterThan(0);
  });

  it('club mixte, partie de padel : « Classée » reste', async () => {
    clubMut.clubSports = [{ sport: { key: 'padel', name: 'Padel' } }, { sport: { key: 'tennis', name: 'Tennis' } }];
    mocked.getOpenMatch.mockResolvedValue(match as never);
    render(<ThemeProvider><OpenMatchDetail matchId="m1" /></ThemeProvider>);
    expect(await screen.findByText('Terrain 1')).toBeInTheDocument();
    expect(screen.getByText('Classée')).toBeInTheDocument();
  });

  it('affiche la carte de la partie et la barre de partage', async () => {
    mocked.getOpenMatch.mockResolvedValue(match as never);
    render(<ThemeProvider><OpenMatchDetail matchId="m1" /></ThemeProvider>);
    expect(await screen.findByText('Terrain 1')).toBeInTheDocument();
    expect(screen.getByText('Ajouter au calendrier')).toBeInTheDocument();
  });

  it('affiche un état « n’existe plus » sur 404', async () => {
    mocked.getOpenMatch.mockRejectedValue(new Error('RESERVATION_NOT_FOUND'));
    render(<ThemeProvider><OpenMatchDetail matchId="nope" /></ThemeProvider>);
    expect(await screen.findByText(/n'existe plus/i)).toBeInTheDocument();
  });

  it('pas encore membre du club : confirmation avant de rejoindre', async () => {
    mocked.getMyMemberships.mockResolvedValue([] as never);
    mocked.getOpenMatch.mockResolvedValue(match as never);
    render(<ThemeProvider><OpenMatchDetail matchId="m1" /></ThemeProvider>);

    fireEvent.click((await screen.findAllByRole('button', { name: /Rejoindre l'équipe/ }))[0]);
    expect(await screen.findByText('Rejoindre cette partie')).toBeInTheDocument();
    expect(screen.getByText('Vous rejoignez aussi le club Club Démo.')).toBeInTheDocument();
  });

  // Le geste vise les PARTICIPANTS, organisateur compris — pas seulement l'organisateur, qui
  // seul dispose du réarrangement complet (`setTeams`).
  it('un participant non-organisateur peut changer de côté', async () => {
    mocked.getOpenMatch.mockResolvedValue({
      ...match, viewerIsParticipant: true, spotsLeft: 2,
      players: [
        { userId: 'u1', firstName: 'T', lastName: 'U', avatarUrl: null, isOrganizer: false, team: 1, slot: 0 },
        { userId: 'u-org', firstName: 'Org', lastName: 'A', avatarUrl: null, isOrganizer: true, team: 2, slot: 0 },
      ],
    } as never);
    render(<ThemeProvider><OpenMatchDetail matchId="m1" /></ThemeProvider>);

    fireEvent.click(await screen.findByRole('button', { name: 'Actions pour T U' }));
    fireEvent.click(screen.getByRole('button', { name: 'Passer à droite' }));

    await waitFor(() => expect(mocked.setMyReservationSlot).toHaveBeenCalledWith('m1', 1, 'session-cookie'));
  });

  it('une partie terminée n’offre plus de changement de côté', async () => {
    const past = new Date(Date.now() - 3600e3).toISOString();
    mocked.getOpenMatch.mockResolvedValue({
      ...match, startTime: past, endTime: past, viewerIsParticipant: true,
      players: [
        { userId: 'u1', firstName: 'T', lastName: 'U', avatarUrl: null, isOrganizer: false, team: 1, slot: 0 },
        { userId: 'u-org', firstName: 'Org', lastName: 'A', avatarUrl: null, isOrganizer: true, team: 2, slot: 0 },
      ],
    } as never);
    render(<ThemeProvider><OpenMatchDetail matchId="m1" /></ThemeProvider>);

    await screen.findByText('Terrain 1');
    expect(screen.queryByRole('button', { name: 'Actions pour T U' })).not.toBeInTheDocument();
  });

  // Ce que voit celui qui arrive de WhatsApp. Le bouton plein « Rejoindre · prix » ajouté le
  // 2026-08-18 a été retiré le 2026-09-09 (décision d'Emil) : le mini-terrain reste le seul
  // chemin pour rejoindre. L'affiche générée, elle, a été retirée de la page le 2026-08-22.
  describe('arrivée depuis un lien partagé', () => {
    const withPrice = { ...match, pricePerPlayer: '6.25', cardVersion: 'v1' };

    it('aucun bouton « Rejoindre » en tête de page, sans l’affiche générée', async () => {
      mocked.getOpenMatch.mockResolvedValue(withPrice as never);
      render(<ThemeProvider><OpenMatchDetail matchId="m1" /></ThemeProvider>);

      await screen.findByText('Terrain 1');
      expect(screen.queryByRole('button', { name: /^Rejoindre ·/ })).not.toBeInTheDocument();
      // ⚠️ Garde du retrait du 2026-08-22 : `card.png` ne sert plus QUE l'aperçu des liens
      // (`generateMetadata`), la page ne l'affiche plus.
      expect(document.body.innerHTML).not.toContain('card.png');
    });
  });

  it('?chat=1 ouvre automatiquement le chat de la partie (cible du bouton Agrandir)', async () => {
    (mocked as unknown as { getChatMessages: jest.Mock }).getChatMessages = jest.fn().mockResolvedValue({
      messages: [], canWrite: true, canModerate: false, resourceName: 'Terrain 1', startTime: match.startTime, timezone: 'Europe/Paris',
    });
    (mocked as unknown as { markInboxRead: jest.Mock }).markInboxRead = jest.fn().mockResolvedValue({ ok: true });
    mocked.getOpenMatch.mockResolvedValue(match as never);
    window.history.pushState({}, '', '/parties/m1?chat=1');

    render(<ThemeProvider><OpenMatchDetail matchId="m1" /></ThemeProvider>);

    expect(await screen.findByRole('dialog', { name: /discussion de la partie/i })).toBeInTheDocument();
  });
});
