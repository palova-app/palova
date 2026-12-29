import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { TournamentDetailClient } from '@/app/tournois/[id]/TournamentDetailClient';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }) }));
jest.mock('@/lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 'tok', ready: true }) }));
jest.mock('@/lib/club/ClubProvider', () => ({
  useClub: () => ({ club: { id: 'c1', slug: 'demo', name: 'Club', timezone: 'Europe/Paris', sports: [] } }),
}));
jest.mock('@/components/layout/ClubNav', () => ({ ClubNav: () => null }));

const getTournament = jest.fn();
const getTournamentParticipants = jest.fn();
const getTournamentDraw = jest.fn();
const getMyTournamentDraw = jest.fn();

jest.mock('@/lib/api', () => ({
  api: {
    getTournament: (...a: unknown[]) => getTournament(...a),
    getTournamentParticipants: (...a: unknown[]) => getTournamentParticipants(...a),
    getTournamentDraw: (...a: unknown[]) => getTournamentDraw(...a),
    getMyTournamentDraw: (...a: unknown[]) => getMyTournamentDraw(...a),
    getMyProfile: jest.fn().mockResolvedValue({ id: 'u1', firstName: 'A', lastName: 'B', phone: '06', sex: 'MALE' }),
    getMyTournaments: jest.fn().mockResolvedValue([]),
    getMyClubMembership: jest.fn().mockResolvedValue({ membershipNo: 'L1', status: 'ACTIVE', isSubscriber: false }),
    getRefereeContact: jest.fn().mockRejectedValue(new Error('x')),
    getTournamentGroupChat: jest.fn().mockResolvedValue({ exists: false }),
  },
  assetUrl: (u: string | null) => u,
}));

const tournament = {
  id: 't1', name: 'Open Test', category: 'P100', gender: 'MEN', openToWomen: true,
  description: null, contactInfo: null, status: 'PUBLISHED',
  startTime: '2099-07-12T07:00:00Z', endTime: '2099-07-12T16:00:00Z',
  registrationDeadline: '2099-07-10T22:00:00Z',
  maxTeams: 16, confirmedCount: 4, waitlistCount: 0, entryFee: null, requirePrepayment: false,
  club: { id: 'c1', name: 'Club', slug: 'demo', timezone: 'Europe/Paris' },
  referee: null, sport: { key: 'padel', label: 'Padel' },
};

const drawMatch = (over: Record<string, unknown> = {}) => ({
  id: 'm1', round: 1, position: 1, label: 'Tour 1', bracketFrom: 1, bracketTo: 4,
  teamA: { players: ['Alice A', 'Anna B'], seed: 1 },
  teamB: { players: ['Bob B', 'Bill C'], seed: 2 },
  teamABye: false, teamBBye: false, sets: null, winner: null, forfeitTeam: null, walkover: false,
  winnerRank: null, loserRank: null, startedAt: null, courtLabel: null,
  winnerToMatchId: null, winnerToSlot: null, loserToMatchId: null, loserToSlot: null,
  ...over,
});

const publicDraw = {
  tournament: { id: 't1', name: 'Open Test', category: 'P100', gender: 'MEN', startTime: tournament.startTime, clubName: 'Club', clubSlug: 'demo', scoreFormat: 'B1' },
  drawStatus: 'RUNNING' as const,
  size: 4, rounds: 2, teamCount: 4,
  matches: [drawMatch()],
  ranking: [{ rank: 1, players: ['Alice A', 'Anna B'] as [string, string], points: null }],
};

const mount = () => render(
  <ThemeProvider><TournamentDetailClient id="t1" /></ThemeProvider>,
);

beforeEach(() => {
  jest.clearAllMocks();
  getTournament.mockResolvedValue(tournament);
  getTournamentParticipants.mockResolvedValue([]);
  getTournamentDraw.mockRejectedValue(new Error('DRAW_NOT_AVAILABLE'));
  getMyTournamentDraw.mockRejectedValue(new Error('DRAW_NOT_AVAILABLE'));
});

describe('les onglets de la page joueur', () => {
  it('avant le tirage : aucune barre d’onglets (un onglet seul ne mène nulle part)', async () => {
    mount();
    expect(await screen.findByRole('region', { name: 'Paires inscrites' })).toBeInTheDocument();
    // ⚠️ Un onglet qui ouvre sur du vide se lit comme une panne : tant que la route publique
    // répond 404, Tableau et Classement n'existent pas — et Accueil, seul, non plus.
    expect(screen.queryByRole('button', { name: 'Accueil' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Paires/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tableau' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Classement' })).not.toBeInTheDocument();
  });

  it('tableau tiré pas lancé (montré avant le tournoi) : Tableau « provisoire », pas de Classement', async () => {
    getTournamentDraw.mockResolvedValue({ ...publicDraw, drawStatus: 'COMPOSING', ranking: [] });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Tableau' }));
    expect(screen.queryByRole('button', { name: 'Classement' })).not.toBeInTheDocument();
    expect(await screen.findByText('Tableau provisoire.')).toBeInTheDocument();
  });

  it('paires cachées jusqu’au jour J : compteur de la fiche, phrase, et seule MA paire', async () => {
    getTournament.mockResolvedValue({ ...tournament, confirmedCount: 14, pairsVisible: false });
    mount();
    // Le compteur vient de la fiche (14), pas de la liste servie (vide ou ma seule paire).
    expect(await screen.findByRole('heading', { name: /Paires inscrites · 14/ })).toBeInTheDocument();
    expect(await screen.findByText(/publiera la liste des paires le jour du tournoi/)).toBeInTheDocument();
    // Le jeton part avec la requête : c'est lui qui rend au lecteur sa paire.
    expect(getTournamentParticipants).toHaveBeenCalledWith('t1', 'tok');
  });

  it('tableau lancé : les quatre onglets', async () => {
    getTournamentDraw.mockResolvedValue(publicDraw);
    mount();
    expect(await screen.findByRole('button', { name: 'Tableau' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Classement' })).toBeInTheDocument();
  });

  it('l’onglet Tableau montre le tableau, le Classement montre les places', async () => {
    getTournamentDraw.mockResolvedValue(publicDraw);
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Tableau' }));
    expect(await screen.findByText('Alice A / Anna B')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Classement' }));
    // « Classement provisoire » et non juste « Classement » : l'onglet porte déjà ce mot, et
    // c'est le TITRE de la liste qu'on veut voir apparaître.
    expect(await screen.findByText('Classement provisoire')).toBeInTheDocument();
  });

  it('les binômes sont listés sous l’accueil, sans clic', async () => {
    getTournamentParticipants.mockResolvedValue([
      { id: 'r1', captain: { firstName: 'Zoe', lastName: 'Dumas', avatarUrl: null }, partner: { firstName: 'Max', lastName: 'Elan', avatarUrl: null }, status: 'CONFIRMED', waitlistPosition: null },
    ]);
    mount();
    expect(await screen.findByText(/Zoe/)).toBeInTheDocument();
  });

  it('les paires quittent l’écran quand on ouvre le Tableau', async () => {
    getTournamentDraw.mockResolvedValue(publicDraw);
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Tableau' }));
    expect(screen.queryByRole('region', { name: 'Paires inscrites' })).not.toBeInTheDocument();
  });
});

describe('« Mon match »', () => {
  const mine = {
    drawStatus: 'RUNNING' as const,
    team: { players: ['Alice A', 'Anna B'] as [string, string], seed: 1 },
    upcoming: {
      label: 'Tour 1', matchNumber: 3, courtLabel: 'Court 2', startedAt: null,
      opponent: ['Bob B', 'Bill C'] as [string, string], source: null,
    },
    played: [],
    rank: null,
    points: null,
  };

  it('annonce le terrain et l’adversaire au joueur inscrit', async () => {
    getTournamentDraw.mockResolvedValue(publicDraw);
    getMyTournamentDraw.mockResolvedValue(mine);
    mount();
    expect(await screen.findByText('Court 2')).toBeInTheDocument();
    expect(screen.getByText('Bob B / Bill C')).toBeInTheDocument();
    expect(screen.getByText(/Votre prochain match/i)).toBeInTheDocument();
  });

  it('dit d’où viendra l’adversaire quand il n’est pas encore connu', async () => {
    getTournamentDraw.mockResolvedValue(publicDraw);
    getMyTournamentDraw.mockResolvedValue({
      ...mine,
      upcoming: { ...mine.upcoming, opponent: null, source: 'Vainqueur M12', courtLabel: null },
    });
    mount();
    expect(await screen.findByText(/vainqueur m12/i)).toBeInTheDocument();
    // Sans terrain, on ne laisse pas le joueur deviner ce qu'il doit faire.
    expect(screen.getByText(/juge-arbitre vous appellera/i)).toBeInTheDocument();
  });

  it('une fois classé, annonce la place et les points', async () => {
    getTournamentDraw.mockResolvedValue({ ...publicDraw, drawStatus: 'COMPLETED' as const });
    getMyTournamentDraw.mockResolvedValue({ ...mine, drawStatus: 'COMPLETED' as const, upcoming: null, rank: 3, points: 60 });
    mount();
    expect(await screen.findByText(/Votre tournoi est terminé/i)).toBeInTheDocument();
    expect(screen.getByText('60 pts')).toBeInTheDocument();
  });

  it('rien pour qui n’est pas inscrit — pas de carte vide', async () => {
    getTournamentDraw.mockResolvedValue(publicDraw);
    getMyTournamentDraw.mockRejectedValue(new Error('NOT_REGISTERED'));
    mount();
    await screen.findByRole('button', { name: 'Tableau' });
    await waitFor(() => expect(getMyTournamentDraw).toHaveBeenCalled());
    expect(screen.queryByText(/Votre prochain match/i)).not.toBeInTheDocument();
  });
});

describe('la convocation du joueur', () => {
  const reg = {
    id: 'r1', status: 'CONFIRMED', createdAt: '2099-07-01T00:00:00Z', convocation: '2099-07-12T08:30:00Z',
    captain: { id: 'u1', firstName: 'A', lastName: 'B', email: 'a@example.com', phone: null },
    partner: { id: 'u2', firstName: 'C', lastName: 'D', email: 'c@example.com', phone: null },
    captainLicense: null, partnerLicense: null, tournament,
  };
  const { api } = jest.requireMock('@/lib/api');

  it('affiche son heure, à l’heure du club, avant le lancement', async () => {
    api.getMyTournaments.mockResolvedValueOnce([reg]);
    mount();
    const card = await screen.findByRole('region', { name: 'Votre convocation' });
    expect(card).toHaveTextContent('10h30');
    expect(card).toHaveTextContent('Soyez là 10 minutes avant');
  });

  it('demande si la paire vient, puis garde la réponse à l’écran', async () => {
    const soon = new Date(Date.now() + 5 * 86_400_000).toISOString();
    getTournament.mockResolvedValue({ ...tournament, startTime: soon });
    api.getMyTournaments.mockResolvedValueOnce([{ ...reg, convocation: null }]);
    api.answerTournamentParticipation = jest.fn().mockResolvedValue({ answer: 'DECLINED' });
    mount();
    const card = await screen.findByRole('region', { name: 'Votre venue' });
    fireEvent.click(within(card).getByRole('button', { name: 'Nous ne pouvons pas' }));
    expect(await screen.findByText('Vous ne venez pas')).toBeInTheDocument();
    // Dire non n'annule rien : le joueur doit le lire.
    expect(card).toHaveTextContent('Votre inscription reste en place');
    expect(api.answerTournamentParticipation).toHaveBeenCalledWith(expect.any(String), 'DECLINED', expect.any(String));
  });

  it('s’efface aussi quand le tournoi est lancé mais le tableau caché', async () => {
    api.getMyTournaments.mockResolvedValueOnce([reg]);
    getMyTournamentDraw.mockResolvedValue({
      drawStatus: 'RUNNING', team: { players: ['A B', 'C D'], seed: null }, upcoming: null, played: [], rank: null, points: null,
    });
    mount();
    expect(await screen.findByRole('region', { name: 'Votre match' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Votre convocation' })).not.toBeInTheDocument();
  });

  it('s’efface dès que le tournoi est lancé', async () => {
    api.getMyTournaments.mockResolvedValueOnce([reg]);
    getTournamentDraw.mockResolvedValue(publicDraw);
    mount();
    expect(await screen.findByRole('button', { name: /Tableau/ })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Votre convocation' })).not.toBeInTheDocument());
  });
});
