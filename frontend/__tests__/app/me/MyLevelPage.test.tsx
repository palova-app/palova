import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import MyLevelPage from '../../../app/me/niveau/page';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

const mockPush = jest.fn(), mockReplace = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn() }),
}));

let clubCtx: {
  slug: string | null;
  club: { id: string; slug: string; name: string; levelSystemEnabled?: boolean; clubSports?: { sport: { id: string; key: string; name: string } }[] } | null;
  loading: boolean;
} = { slug: null, club: null, loading: false };
jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => clubCtx }));

jest.mock('../../../components/layout/ClubNav', () => ({ ClubNav: () => <nav /> }));

jest.mock('../../../lib/api', () => ({
  api: {
    getMyProfile: jest.fn(), getMyClubs: jest.fn(), getMyClubMembership: jest.fn(),
    getMyClubPackages: jest.fn(), getMyClubSubscriptions: jest.fn(), getMyPayments: jest.fn(),
    getMyPaymentMethod: jest.fn(), removeMyPaymentMethod: jest.fn(),
    getAccountDeletionSummary: jest.fn(), deleteMyAccount: jest.fn(),
    updateMyProfile: jest.fn(), updateMyClubMembership: jest.fn(), uploadMyAvatar: jest.fn(),
    getMyFftSheet: jest.fn(), getMyPadelResults: jest.fn(), getMyFftRanking: jest.fn(), getFftRankingList: jest.fn(),
    getMyPadel: jest.fn().mockResolvedValue({ current: { month: '2026-12' }, ranks: [] }),
    getMyRating: jest.fn().mockResolvedValue(null), getRatingHistory: jest.fn().mockResolvedValue([]),
    getMyClubMatchStats: jest.fn(), calibrateRating: jest.fn(), changePassword: jest.fn(), exportMyData: jest.fn(),
    // Bilan + courbe de l'onglet Niveau : c'est l'endpoint de la FICHE JOUEUR, lu sur soi —
    // le même que celui servi à qui consulte mon profil, pour que les deux ne divergent plus.
    // Résolu par défaut ici (et pas seulement dans un beforeEach) : l'effet tourne dans TOUS
    // les describes du fichier, y compris ceux qui ne parlent pas du niveau.
    getPlayerProfile: jest.fn().mockResolvedValue({ stats: null, levelPoints: [] }),
    // Gardé mocké alors que la page ne l'appelle plus : c'est ce qui permet d'affirmer
    // qu'aucun agrégat n'est refait localement à partir de mes matchs.
    getMyMatches: jest.fn().mockResolvedValue([]),
    getSports: jest.fn().mockResolvedValue([]),
    // Ex-onglet « Classement » de /parties, désormais dans Niveau (hôte club seulement).
    getClubLeaderboard: jest.fn(),
    // Onglet « Mes clubs ».
    getMyMemberships: jest.fn(), leaveClub: jest.fn(), setClubFavorite: jest.fn(),
  },
  assetUrl: (p: string | null) => (p ? `http://localhost:3001${p}` : null),
}));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api } = require('../../../lib/api') as { api: Record<string, jest.Mock> };

const profile = {
  id: 'u1', email: 'jean@palova.fr', firstName: 'Jean', lastName: 'Dupont', pseudo: null, phone: '0600000000', sex: 'MALE',
  birthDate: '1990-01-01T00:00:00.000Z', avatarUrl: null, locale: 'fr', isSuperAdmin: false, showInLeaderboard: false,
  autoMatchProposals: false, acceptsFriendRequests: false, acceptsDirectMessages: true, preferredSport: null,
};

const PADEL = { id: 'sport-padel', key: 'padel', name: 'Padel', icon: '🎾', published: true };

/** Bilan servi par le serveur — le MÊME objet que celui de la fiche joueur. */
const mkAggregate = (over: Record<string, unknown> = {}) => ({
  played: 2, wins: 2, losses: 0, winRate: 100,
  setsWon: 4, setsLost: 0, gamesWon: 24, gamesLost: 14,
  currentStreak: 2, bestWinStreak: 2, form: ['W', 'W'],
  partners: [], opponents: [], nemesis: null, favouriteOpponent: null, playPattern: null,
  ...over,
});

/** Réponse de `getPlayerProfile` sur SOI : seuls le bilan et la courbe sont lus ici. */
const mkMyProfileCard = (stats: unknown, levelPoints: { playedAt: string; level: number }[] = []) => ({
  header: {}, canViewStats: true, statsClosedReason: null, canRequestStats: false,
  matches: [], matchesTotal: 0, hasMoreMatches: false, together: null,
  levelPoints, stats,
});

const PEER = (userId: string, firstName: string, played: number, wins: number) =>
  ({ userId, firstName, lastName: 'Durand', pseudo: null, played, wins });

const wrap = () => render(<ThemeProvider><MyLevelPage /></ThemeProvider>);
const onClub = () => { clubCtx = { slug: 'demo', club: { id: 'c1', slug: 'demo', name: 'Club Démo', clubSports: [{ sport: { id: 's', key: 'padel', name: 'Padel' } }] }, loading: false }; };


const padel = (ranks: object[] = [{ month: '2026-11', rank: 8013 }, { month: '2026-12', rank: 7982 }]) => ({
  current: { month: '2026-12', date: '2026-12-01', official: true }, next: { month: '2027-01', date: '2027-01-05', official: true },
  oldestMonth: '2026-01', ranks, goal: null, shared: false, sharing: 'ALLOWED', licensed: ranks.length > 0,
});
const SHEET = {
  month: '2026-12', rank: 7982, total: 166515, points: 1220, evolution: '+31', tournaments: 30, league: { name: 'OCCITANIE', rank: 700, total: 12000 },
  clubs: [{ name: 'Club Démo', rank: 21, total: 298 }], best: { rank: 7982, month: '2026-12' }, history: [{ month: '2026-11', rank: 8013 }, { month: '2026-12', rank: 7982 }],
};
const result = (over: object = {}) => ({
  tournamentId: 't1', name: 'Open de Noël', date: new Date().toISOString(), category: 'P250', club: { name: 'Club Démo', slug: 'demo' }, partner: 'Ines Andre', place: 2, teams: 16, points: 200, ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  window.history.replaceState(null, '', '/me/niveau');
  document.cookie = 'pv_auth=1; path=/';
  clubCtx = { slug: null, club: null, loading: false };
  api.getMyProfile.mockResolvedValue(profile);
  api.getMyClubMembership.mockResolvedValue({ membershipNo: '1234567', status: 'ACTIVE', isSubscriber: false });
  api.getMyRating.mockResolvedValue({ calibrated: true, level: 5.2, tier: 'Intermédiaire', isProvisional: false, reliability: 80 });
  api.getMyPadel.mockResolvedValue(padel());
  api.getMyFftSheet.mockResolvedValue({ sheet: null });
  api.getMyPadelResults.mockResolvedValue([]);
  api.getMyFftRanking.mockResolvedValue({ ranking: null, state: { kind: 'NO_IMPORT' } });
  api.getFftRankingList.mockResolvedValue({ month: null, months: [], leagues: [], total: 0, page: 1, pageSize: 50, rows: [] });
  api.getPlayerProfile.mockResolvedValue(mkMyProfileCard(null));
  api.getClubLeaderboard.mockResolvedValue({ sport: 'padel', entries: [], me: { optedIn: true, ranked: false, rank: null, level: null, matchesPlayed: 0, matchesToGo: 0 } });
});
afterEach(() => { document.cookie = 'pv_auth=; max-age=0; path=/'; });

describe('côté Palova', () => {
  // ⚠️ **Le bilan et la courbe viennent de l'endpoint de la FICHE JOUEUR, lu sur soi** — c'est
  // l'invariant que ce test garde : tant que la page interroge cette route avec MON id, ce que
  // je lis sur ma page est, par construction, ce que mon partenaire lit sur ma fiche. Le jour
  // où quelqu'un réintroduit un agrégat local, cette assertion tombe.
  it('la page lit la fiche joueur sur soi : bilan + progression, sans répéter le niveau', async () => {
    api.getMyRating.mockResolvedValue({ calibrated: true, level: 5.2, tier: 'Intermédiaire', isProvisional: false, reliability: 80 });
    api.getSports.mockResolvedValue([PADEL]);
    api.getPlayerProfile.mockResolvedValue(mkMyProfileCard(mkAggregate(), [
      { playedAt: '2026-06-01T10:00:00.000Z', level: 4.4 },
      { playedAt: '2026-07-01T10:00:00.000Z', level: 5.2 },
    ]));
    wrap();
    expect(await screen.findByRole('region', { name: 'Bilan' })).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Progression' })).toBeInTheDocument();
    // Les blocs de la fiche, pas un panneau maison : anneau (« 2 matchs joués ») et pastilles V/D.
    expect(screen.getByText('2 V')).toBeInTheDocument();
    expect(screen.getByText('0 D')).toBeInTheDocument();
    expect(api.getPlayerProfile).toHaveBeenCalledWith('u1', 'session-cookie', 10, '');
    // Le hero du panneau supprimé ne doit pas revenir : `LevelBadge` porte déjà le niveau.
    expect(screen.queryByText(/Votre niveau/)).toBeNull();
    // Les deux sources qui faisaient diverger les deux écrans ne sont plus lues du tout.
    expect(api.getMyClubMatchStats).not.toHaveBeenCalled();
    expect(api.getMyMatches).not.toHaveBeenCalled();
  });

  // Le lien manquait : la fiche existait pour tout le monde sauf pour son propriétaire. Il est
  // posé au pied du bilan, avec la phrase qui dit qui le voit — « qui voit ça ? » et « qu'est-ce
  // qu'ils voient ? » sont la même question.
  it('la page mène à ma propre fiche, sous les chiffres qu’elle expose', async () => {
    api.getMyRating.mockResolvedValue({ calibrated: true, level: 5.2, tier: 'Intermédiaire', isProvisional: false, reliability: 80 });
    api.getPlayerProfile.mockResolvedValue(mkMyProfileCard(mkAggregate()));
    wrap();
    const bilan = await screen.findByRole('region', { name: 'Bilan' });
    expect(within(bilan).getByRole('link', { name: /Voir ma fiche/ })).toHaveAttribute('href', '/joueurs/u1');
  });

  // Les partenaires et adversaires n'existaient QUE sur la fiche d'un autre : sur ma page, la
  // moitié la plus utile du bilan était invisible.
  it('la page porte mes partenaires et adversaires, à la première personne', async () => {
    api.getMyRating.mockResolvedValue({ calibrated: true, level: 5.2, tier: 'Intermédiaire', isProvisional: false, reliability: 80 });
    api.getPlayerProfile.mockResolvedValue(mkMyProfileCard(mkAggregate({
      partners: [PEER('p1', 'Ines', 4, 3)],
      opponents: [PEER('o1', 'Karim', 3, 1)],
    })));
    wrap();
    expect(await screen.findByRole('region', { name: 'Avec qui je joue' })).toBeInTheDocument();
    expect(screen.getByText('Mes partenaires')).toBeInTheDocument();
    expect(screen.getByText('Mes adversaires')).toBeInTheDocument();
    expect(screen.queryByText('Ses partenaires')).toBeNull();
  });

  // Le trou le plus visible de l'ancien onglet : un bilan de N matchs sans qu'aucun de ces
  // matchs ne soit affiché — alors que n'importe qui les lisait sur ma fiche.
  it('la page porte mes derniers matchs, cherchables', async () => {
    api.getMyRating.mockResolvedValue({ calibrated: true, level: 5.2, tier: 'Intermédiaire', isProvisional: false, reliability: 80 });
    api.getPlayerProfile.mockResolvedValue({
      ...mkMyProfileCard(mkAggregate()),
      matches: [{
        matchId: 'm1', status: 'CONFIRMED', sets: [[6, 3], [6, 4]], playedAt: '2026-07-12T18:00:00.000Z',
        winningTeam: 1, myTeam: 1, levelDelta: 0.06,
        players: [
          { userId: 'u1', team: 1, firstName: 'Jean', lastName: 'Dupont', pseudo: null, isMe: true, level: 5.2 },
          { userId: 'u9', team: 2, firstName: 'Léa', lastName: 'Girard', pseudo: null, isMe: false, level: 5.1 },
        ],
      }],
      matchesTotal: 1,
    });
    wrap();
    expect(await screen.findByRole('region', { name: 'Mes derniers matchs' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Chercher un joueur/)).toBeInTheDocument();
    expect(screen.getAllByText('Léa Girard').length).toBeGreaterThan(0);
  });

  it('sur l’app d’un club, l’agrégat annonce qu’il dépasse ce club', async () => {
    onClub();
    api.getMyRating.mockResolvedValue({ calibrated: true, level: 5.2, tier: 'Intermédiaire', isProvisional: false, reliability: 80 });
    api.getPlayerProfile.mockResolvedValue(mkMyProfileCard(mkAggregate()));
    wrap();
    expect(await screen.findByText('tous vos clubs')).toBeInTheDocument();
  });

  it('hôte club : la liste entière du club, directement', async () => {
    onClub();
    api.getClubLeaderboard.mockResolvedValue({
      sport: 'padel',
      entries: [
        { rank: 1, userId: 'u1', firstName: 'Jean', lastName: 'Dupont', avatarUrl: null, level: 5.2, tier: 'Intermédiaire', matchesPlayed: 10 },
        { rank: 2, userId: 'u2', firstName: 'Ines', lastName: 'Andre', avatarUrl: null, level: 4.8, tier: 'Intermédiaire', matchesPlayed: 8 },
      ],
      me: { optedIn: true, ranked: true, rank: 1, level: 5.2, matchesPlayed: 10, matchesToGo: 0 },
    });
    wrap();
    const list = await screen.findByRole('region', { name: 'Classement du club' });
    expect(await within(list).findAllByTestId('lb-name')).toHaveLength(2);
    expect(within(screen.getByRole('region', { name: 'Mes chiffres' })).getByText('niveau Palova')).toBeInTheDocument();
  });

  it('hôte plateforme : la page ne parle pas de classement (pas de club)', async () => {
    wrap();
    await screen.findByRole('region', { name: 'Mon niveau' });
    expect(screen.queryByRole('region', { name: 'Classement du club' })).not.toBeInTheDocument();
    expect(api.getClubLeaderboard).not.toHaveBeenCalled();
  });

  it('niveau non calibré : état neutre, « Affiner » révèle le calibrage', async () => {
    api.getMyRating.mockResolvedValue({ calibrated: false, level: null, tier: '—', isProvisional: true, reliability: 10 });
    wrap();
    expect(await screen.findByText(/Niveau en cours de calibrage/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Affiner mon niveau/ }));
    expect(await screen.findByText(/Place le curseur sur le niveau/)).toBeInTheDocument();
  });

  it('calibrer envoie le niveau choisi', async () => {
    api.getMyRating.mockResolvedValue({ calibrated: false, level: null, tier: '—', isProvisional: true, reliability: 10 });
    api.calibrateRating.mockResolvedValue({ calibrated: true, level: 4, tier: 'Intermédiaire', isProvisional: true, reliability: 40 });
    wrap();
    fireEvent.click(await screen.findByRole('button', { name: /Affiner mon niveau/ }));
    // Le curseur vaut 4 par défaut (DEFAULT dans LevelCalibration).
    fireEvent.click(await screen.findByRole('button', { name: 'Valider mon niveau' }));
    await waitFor(() => expect(api.calibrateRating).toHaveBeenCalledWith(4, 'session-cookie', 'padel'));
  });
});

describe('côté FFT', () => {
  const openFft = async () => fireEvent.click(await screen.findByRole('link', { name: /Rang FFT/ }));

  it('le terrain change de côté sans recharger, et l’adresse suit', async () => {
    wrap();
    await openFft();
    expect(await screen.findByRole('region', { name: 'Mon palmarès' })).toBeInTheDocument();
    expect(window.location.search).toBe('?cote=fft');
    expect(screen.queryByRole('region', { name: 'Mon niveau' })).toBeNull();
  });
  it('fiche trouvée : rang, points, progression, meilleur, et les trois places', async () => {
    onClub();
    window.history.replaceState(null, '', '/me/niveau?cote=fft');
    api.getMyFftSheet.mockResolvedValue({ sheet: SHEET });
    wrap();
    const box = within(await screen.findByRole('region', { name: 'Mes chiffres' }));
    for (const t of ['Rang en France', 'Points', '+31', 'Meilleur classement', 'En France', 'Occitanie', 'Club Démo']) expect(box.getByText(t)).toBeInTheDocument();
    expect(box.getByText(/166\s515/)).toBeInTheDocument();
    expect(screen.getByText(/licence 1234567/)).toBeInTheDocument();
  });
  it('sans classement chargé : le rang déclaré, et aucun chiffre inventé', async () => {
    window.history.replaceState(null, '', '/me/niveau?cote=fft');
    wrap();
    const box = within(await screen.findByRole('region', { name: 'Mes chiffres' }));
    expect(box.getByText('Rang déclaré')).toBeInTheDocument();
    expect(box.queryByText('Points')).toBeNull();
    expect(box.queryByText('En France')).toBeNull();
    expect(await screen.findByText(/pas encore disponible dans Palova/)).toBeInTheDocument();
  });
  it('palmarès : place, partenaire, points, et les vieux tournois dans « Tous »', async () => {
    window.history.replaceState(null, '', '/me/niveau?cote=fft');
    api.getMyPadelResults.mockResolvedValue([result(), result({ tournamentId: 't2', name: 'Vieux', date: '2020-01-01T10:00:00.000Z', points: null })]);
    wrap();
    const box = within(await screen.findByRole('region', { name: 'Mon palmarès' }));
    expect(await box.findByText('P250, Open de Noël')).toBeInTheDocument();
    expect(box.getByText(/avec Ines Andre/)).toBeInTheDocument();
    expect(box.getByText('+200 points')).toBeInTheDocument();
    expect(box.queryByText('P250, Vieux')).toBeNull();
    fireEvent.click(box.getByText('Tous (2)'));
    expect(box.getByText('P250, Vieux')).toBeInTheDocument();
  });
  it('club sans niveau : le côté FFT seul', async () => {
    onClub();
    clubCtx.club!.levelSystemEnabled = false;
    wrap();
    expect(await screen.findByRole('region', { name: 'Mon palmarès' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Niveau Palova/ })).toBeNull();
  });
});
