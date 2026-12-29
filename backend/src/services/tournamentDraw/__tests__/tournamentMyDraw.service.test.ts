import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { TournamentDrawService } from '../tournamentDraw.service';
import { DEFAULT_SCORE_FORMAT } from '../scoreFormat';
import { _setPointsTables } from '../fftPoints';

const service = new TournamentDrawService();

/** Tableau de 4 lancé : 2 demies (m1, m2) + finale (m3) + petite finale (m4). */
const CONFIG = {
  mode: 'SEEDED', teamCount: 4, size: 4, byes: 0, seedCount: 2,
  regIds: ['reg-1', 'reg-2', 'reg-3', 'reg-4'],
  composedAt: '2026-09-20T08:00:00.000Z', startedAt: '2026-09-20T09:00:00.000Z',
};

const tournament = (over: Record<string, unknown> = {}) => ({
  id: 't1', category: 'P100', gender: 'MEN', status: 'PUBLISHED',
  drawStatus: 'RUNNING', drawConfig: CONFIG, scoreFormat: DEFAULT_SCORE_FORMAT,
  ...over,
});

const row = (over: Record<string, unknown> = {}) => ({
  id: 'm?', round: 1, position: 1, label: 'Tour 1', bracketFrom: 1, bracketTo: 4,
  teamARegistrationId: null, teamBRegistrationId: null, teamABye: false, teamBBye: false,
  winnerToMatchId: null, winnerToSlot: null, loserToMatchId: null, loserToSlot: null,
  winnerRank: null, loserRank: null, sets: null, winner: null, forfeitTeam: null,
  playedAt: null, startedAt: null, courtLabel: null,
  ...over,
});

/** reg-1 joue reg-4 en m1 ; reg-2 joue reg-3 en m2 ; vainqueurs en finale m3. */
const matches = (over: Record<string, Record<string, unknown>> = {}) => [
  row({ id: 'm1', position: 1, teamARegistrationId: 'reg-1', teamBRegistrationId: 'reg-4', winnerToMatchId: 'm3', winnerToSlot: 1, loserToMatchId: 'm4', loserToSlot: 1, ...over.m1 }),
  row({ id: 'm2', position: 2, teamARegistrationId: 'reg-2', teamBRegistrationId: 'reg-3', winnerToMatchId: 'm3', winnerToSlot: 2, loserToMatchId: 'm4', loserToSlot: 2, ...over.m2 }),
  row({ id: 'm3', round: 2, position: 1, label: 'Finale', winnerRank: 1, loserRank: 2, ...over.m3 }),
  row({ id: 'm4', round: 2, position: 2, label: 'Places 3-4', winnerRank: 3, loserRank: 4, ...over.m4 }),
];

const named = (id: string, n: number) => ({
  id,
  captain: { firstName: `Cap${n}`, lastName: 'Nom' },
  partner: { firstName: `Par${n}`, lastName: 'Nom' },
});

/** Pose le tournoi, l'inscription du lecteur et les matchs. */
function mockDraw(opts: {
  tournamentOver?: Record<string, unknown>;
  mine?: unknown;
  rows?: ReturnType<typeof matches>;
} = {}) {
  prismaMock.tournament.findUnique.mockResolvedValue(tournament(opts.tournamentOver) as any);
  prismaMock.tournamentRegistration.findFirst.mockResolvedValue(
    (opts.mine === undefined ? named('reg-1', 1) : opts.mine) as any,
  );
  prismaMock.tournamentMatch.findMany.mockResolvedValue((opts.rows ?? matches()) as any);
  prismaMock.tournamentRegistration.findMany.mockResolvedValue(
    [named('reg-1', 1), named('reg-2', 2), named('reg-3', 3), named('reg-4', 4)] as any,
  );
}

beforeEach(() => { jest.clearAllMocks(); });

describe('getMyDraw — les gardes', () => {
  it('tableau tiré pas lancé : refusé par défaut (tableau au jour J)', async () => {
    mockDraw({ tournamentOver: { drawStatus: 'COMPOSING' } });
    await expect(service.getMyDraw('t1', 'cap-1')).rejects.toThrow('DRAW_NOT_AVAILABLE');
  });

  it('tableau tiré pas lancé : servi quand le J/A le montre dès le tirage', async () => {
    mockDraw({ tournamentOver: { drawStatus: 'COMPOSING', drawVisibility: 'OPEN' } });
    await expect(service.getMyDraw('t1', 'cap-1')).resolves.toMatchObject({ drawStatus: 'COMPOSING' });
  });

  it('tableau « jamais » public : l’inscrit garde SON match une fois lancé', async () => {
    mockDraw({ tournamentOver: { drawVisibility: 'NEVER' } });
    await expect(service.getMyDraw('t1', 'cap-1')).resolves.toBeDefined();
  });

  it('refuse un tableau jamais tiré', async () => {
    mockDraw({ tournamentOver: { drawStatus: 'NONE' } });
    await expect(service.getMyDraw('t1', 'cap-1')).rejects.toThrow('DRAW_NOT_AVAILABLE');
  });

  it('refuse sur un tournoi en brouillon, comme la route publique', async () => {
    mockDraw({ tournamentOver: { status: 'DRAFT' } });
    await expect(service.getMyDraw('t1', 'cap-1')).rejects.toThrow('TOURNAMENT_NOT_FOUND');
  });

  it('refuse à qui n’a pas de binôme confirmé', async () => {
    // ⚠️ Une inscription en liste d'attente n'est dans AUCUN match : lui servir un écran vide
    // serait pire que de ne rien lui proposer.
    mockDraw({ mine: null });
    await expect(service.getMyDraw('t1', 'inconnu')).rejects.toThrow('NOT_REGISTERED');
  });

  it('cherche bien le lecteur des DEUX côtés du binôme', async () => {
    mockDraw();
    await service.getMyDraw('t1', 'par-1');
    const where = (prismaMock.tournamentRegistration.findFirst.mock.calls[0]?.[0] as any)?.where;
    expect(where.status).toBe('CONFIRMED');
    expect(where.OR).toEqual([{ captainUserId: 'par-1' }, { partnerUserId: 'par-1' }]);
  });
});

describe('getMyDraw — mon prochain match', () => {
  it('rend le binôme, le match à venir, son terrain et son adversaire', async () => {
    mockDraw({ rows: matches({ m1: { courtLabel: 'Court 2' } }) });
    const me = await service.getMyDraw('t1', 'cap-1');
    expect(me.team.players).toEqual(['Cap1 Nom', 'Par1 Nom']);
    expect(me.upcoming).toMatchObject({
      label: 'Tour 1', matchNumber: 1, courtLabel: 'Court 2',
      opponent: ['Cap4 Nom', 'Par4 Nom'], source: null,
    });
  });

  it('dit d’où viendra l’adversaire tant qu’il n’est pas connu', async () => {
    // reg-1 a gagné m1 et attend en finale le vainqueur de m2.
    mockDraw({
      rows: matches({
        m1: { sets: [[6, 3]], winner: 1 },
        m3: { teamARegistrationId: 'reg-1' },
      }),
    });
    const me = await service.getMyDraw('t1', 'cap-1');
    expect(me.upcoming).toMatchObject({ label: 'Finale', opponent: null, source: 'Vainqueur M2' });
  });

  it('écrit les manches du côté du LECTEUR, jamais de l’équipe A', async () => {
    // reg-3 est l'équipe B de m2 et l'a gagné 3-6 4-6 (vu de A).
    mockDraw({ mine: named('reg-3', 3), rows: matches({ m2: { sets: [[3, 6], [4, 6]], winner: 2 } }) });
    const me = await service.getMyDraw('t1', 'cap-3');
    expect(me.played).toHaveLength(1);
    expect(me.played[0]).toMatchObject({ sets: [[6, 3], [6, 4]], won: true, opponent: ['Cap2 Nom', 'Par2 Nom'] });
  });

  it('un match en cours porte son heure de lancement', async () => {
    mockDraw({ rows: matches({ m1: { startedAt: new Date('2026-09-20T10:00:00.000Z'), courtLabel: 'Court 1' } }) });
    const me = await service.getMyDraw('t1', 'cap-1');
    expect(me.upcoming?.startedAt).toEqual(new Date('2026-09-20T10:00:00.000Z'));
  });
});

describe('getMyDraw — ma place', () => {
  it('rend la place finale une fois la bande tranchée', async () => {
    // reg-1 perd m1 puis perd m4 → 4ᵉ.
    mockDraw({
      rows: matches({
        m1: { sets: [[3, 6]], winner: 2 },
        m2: { sets: [[6, 3]], winner: 1 },
        m3: { teamARegistrationId: 'reg-4', teamBRegistrationId: 'reg-2', sets: [[6, 0]], winner: 1 },
        m4: { teamARegistrationId: 'reg-1', teamBRegistrationId: 'reg-3', sets: [[2, 6]], winner: 2 },
      }),
      tournamentOver: { drawStatus: 'COMPLETED' },
    });
    const me = await service.getMyDraw('t1', 'cap-1');
    expect(me.rank).toBe(4);
    expect(me.upcoming).toBeNull();
    expect(me.played).toHaveLength(2);
  });

  it('rend les points du barème fédéral, calculés une seule fois côté serveur', async () => {
    // P100 messieurs à 4 paires, 4ᵉ place. Le chiffre vient de `fftPointsTables.ts`, relevé du
    // document officiel : l'écran et l'export lisent celui-ci, jamais le leur.
    mockDraw({
      rows: matches({
        m1: { sets: [[3, 6]], winner: 2 },
        m2: { sets: [[6, 3]], winner: 1 },
        m3: { teamARegistrationId: 'reg-4', teamBRegistrationId: 'reg-2', sets: [[6, 0]], winner: 1 },
        m4: { teamARegistrationId: 'reg-1', teamBRegistrationId: 'reg-3', sets: [[2, 6]], winner: 2 },
      }),
      tournamentOver: { drawStatus: 'COMPLETED' },
    });
    const me = await service.getMyDraw('t1', 'cap-1');
    expect(me.points).toBe(40);
  });

  it('ne promet aucun point quand le barème ne couvre pas le cas', async () => {
    // ⚠️ `null` n'est PAS zéro : la colonne se masque, elle n'annonce jamais « 0 point » à une
    // paire qui a fini 4ᵉ. Tables vidées le temps du test — corriger ou compléter le barème ne
    // doit pas éteindre cette garde en silence.
    const restore = _setPointsTables({});
    try {
      mockDraw({
        rows: matches({
          m1: { sets: [[3, 6]], winner: 2 },
          m2: { sets: [[6, 3]], winner: 1 },
          m3: { teamARegistrationId: 'reg-4', teamBRegistrationId: 'reg-2', sets: [[6, 0]], winner: 1 },
          m4: { teamARegistrationId: 'reg-1', teamBRegistrationId: 'reg-3', sets: [[2, 6]], winner: 2 },
        }),
        tournamentOver: { drawStatus: 'COMPLETED' },
      });
      const me = await service.getMyDraw('t1', 'cap-1');
      expect(me.points).toBeNull();
    } finally {
      restore();
    }
  });
});
