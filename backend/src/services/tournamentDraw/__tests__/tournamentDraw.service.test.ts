import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { TournamentDrawService } from '../tournamentDraw.service';

/** LCG déterministe pour les compositions. */
const lcg = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

/**
 * Tournoi padel nominal, prêt à composer.
 *
 * ⚠️ Le format est figé sur B1 (2 sets + super TB), JAMAIS sur `DEFAULT_SCORE_FORMAT` : ces
 * tests saisissent des scores à plusieurs manches pour éprouver la propagation, et suivre le
 * défaut du produit les faisait tomber en bloc le jour où il est passé à un format à manche
 * unique. C'est le moteur qu'on teste ici, pas le format proposé à la création.
 */
function drawTournament(overrides: Record<string, unknown> = {}) {
  return {
    id: 't1',
    name: 'P100 du club',
    status: 'PUBLISHED',
    drawStatus: 'NONE',
    drawConfig: null,
    scoreFormat: 'B1',
    clubSport: { sportId: 'sport-padel', sport: { key: 'padel' } },
    ...overrides,
  };
}

/**
 * N inscriptions occupantes reg-1..reg-N (capitaine/coéquipier nommés).
 * `overrides` permet de doter une inscription précise (par regId) de classements distincts.
 */
function registrations(
  n: number,
  overrides: Record<string, Partial<{ captainRankPoints: number | null; partnerRankPoints: number | null }>> = {},
) {
  return Array.from({ length: n }, (_, i) => {
    const id = `reg-${i + 1}`;
    return {
      id,
      seedWeight: null,
      captainRankPoints: null,
      partnerRankPoints: null,
      createdAt: new Date(2026, 6, 1, 10, i),
      captainUserId: `cap-${i + 1}`,
      partnerUserId: `par-${i + 1}`,
      captain: { firstName: `Cap${i + 1}`, lastName: 'Nom' },
      partner: { firstName: `Par${i + 1}`, lastName: 'Nom' },
      ...overrides[id],
    };
  });
}

/** Chemin nominal : tournoi + inscriptions + transaction pass-through. */
function mockComposeHappyPath(n: number, overrides: Record<string, unknown> = {}) {
  prismaMock.tournament.findFirst.mockResolvedValue(drawTournament(overrides) as any);
  prismaMock.tournamentRegistration.findMany.mockResolvedValue(registrations(n) as any);
  prismaMock.playerRating.findMany.mockResolvedValue([] as any);
  prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
  prismaMock.$queryRaw.mockResolvedValue([] as any);
}

/** Compose N binômes et renvoie les lignes de matchs capturées (la « base » des tests suivants). */
async function composeAndCaptureRows(svc: TournamentDrawService, n: number) {
  mockComposeHappyPath(n);
  await svc.composeDraw('club-demo', 't1', 'actor', { mode: 'SEEDED', rng: lcg(42) });
  const rows = (prismaMock.tournamentMatch.createMany.mock.calls[0][0] as any).data as any[];
  const config = (prismaMock.tournament.update.mock.calls[0][0] as any).data.drawConfig;
  // les lignes créées n'ont ni résultat ni horodatage : on complète comme la base le ferait
  return {
    rows: rows.map((r) => ({
      sets: null, winner: null, forfeitTeam: null, playedAt: null, startedAt: null, courtLabel: null, ...r,
    })),
    config,
  };
}

/** Applique sur `rows` les updates de matchs passés à prismaMock depuis `fromCall`. */
function applyMatchUpdates(rows: any[], fromCall = 0) {
  for (const call of prismaMock.tournamentMatch.update.mock.calls.slice(fromCall)) {
    const { where, data } = call[0] as any;
    const row = rows.find((r) => r.id === where.id);
    const normalized = { ...data };
    // Prisma.DbNull (sentinelle objet) ↔ NULL SQL : la « base » des tests stocke null
    if (normalized.sets !== undefined && normalized.sets !== null && !Array.isArray(normalized.sets)) {
      normalized.sets = null;
    }
    Object.assign(row, normalized);
  }
}

describe('TournamentDrawService.composeDraw', () => {
  let svc: TournamentDrawService;
  beforeEach(() => {
    jest.clearAllMocks();
    svc = new TournamentDrawService();
  });

  it('compose 12 binômes → 32 matchs, drawStatus COMPOSING, config complète, journal DRAW_COMPOSE', async () => {
    mockComposeHappyPath(12);
    await svc.composeDraw('club-demo', 't1', 'actor', { mode: 'SEEDED', rng: lcg(1) });

    expect(prismaMock.tournamentMatch.deleteMany).toHaveBeenCalledWith({ where: { tournamentId: 't1' } });
    const created = (prismaMock.tournamentMatch.createMany.mock.calls[0][0] as any).data;
    expect(created).toHaveLength(32);
    // 4 byes au tour 1, faisant tous face à une équipe réelle
    const r1 = created.filter((m: any) => m.round === 1);
    expect(r1.filter((m: any) => m.teamABye || m.teamBBye)).toHaveLength(4);
    for (const m of r1) {
      expect(m.teamABye && m.teamBBye).toBe(false);
    }
    const update = (prismaMock.tournament.update.mock.calls[0][0] as any).data;
    expect(update.drawStatus).toBe('COMPOSING');
    expect(update.drawConfig).toMatchObject({ mode: 'SEEDED', teamCount: 12, size: 16, byes: 4, seedCount: 4 });
    expect(update.drawConfig.regIds).toHaveLength(12);
    expect(prismaMock.tournamentLogEntry.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ kind: 'DRAW_COMPOSE' }) }),
    );
  });

  it('résout le routage winnerTo/loserTo en identifiants de matchs créés', async () => {
    const { rows } = await composeAndCaptureRows(svc, 4);
    const ids = new Set(rows.map((r) => r.id));
    const r1 = rows.filter((r) => r.round === 1);
    for (const m of r1) {
      expect(ids.has(m.winnerToMatchId)).toBe(true);
      expect(ids.has(m.loserToMatchId)).toBe(true);
    }
    const finale = rows.find((r) => r.winnerRank === 1)!;
    expect(finale.loserRank).toBe(2);
  });

  it('refuse un tournoi non padel (NOT_PADEL_TOURNAMENT)', async () => {
    mockComposeHappyPath(12, { clubSport: { sportId: 's2', sport: { key: 'tennis' } } });
    await expect(svc.composeDraw('club-demo', 't1', 'actor', { mode: 'SEEDED' })).rejects.toThrow('NOT_PADEL_TOURNAMENT');
  });

  it('refuse un tournoi annulé (TOURNAMENT_CANCELLED)', async () => {
    mockComposeHappyPath(12, { status: 'CANCELLED' });
    await expect(svc.composeDraw('club-demo', 't1', 'actor', { mode: 'SEEDED' })).rejects.toThrow('TOURNAMENT_CANCELLED');
  });

  it('refuse quand le tableau est lancé (DRAW_RUNNING)', async () => {
    mockComposeHappyPath(12, { drawStatus: 'RUNNING' });
    await expect(svc.composeDraw('club-demo', 't1', 'actor', { mode: 'SEEDED' })).rejects.toThrow('DRAW_RUNNING');
  });

  it('refuse un effectif hors 4..50 (DRAW_SIZE_INVALID)', async () => {
    mockComposeHappyPath(3);
    await expect(svc.composeDraw('club-demo', 't1', 'actor', { mode: 'SEEDED' })).rejects.toThrow('DRAW_SIZE_INVALID');
  });

  it('inconnu dans le club → TOURNAMENT_NOT_FOUND', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(null as any);
    await expect(svc.composeDraw('club-demo', 't1', 'actor', { mode: 'SEEDED' })).rejects.toThrow('TOURNAMENT_NOT_FOUND');
  });
});

describe('TournamentDrawService.updateSeedWeights', () => {
  let svc: TournamentDrawService;
  beforeEach(() => {
    jest.clearAllMocks();
    svc = new TournamentDrawService();
  });

  it('persiste un poids manuel quand aucun classement n’est connu', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'COMPOSING' }) as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue(
      { seedWeight: null, captainRankPoints: null, partnerRankPoints: null } as any,
    );
    await svc.updateSeedWeights('club-demo', 't1', [{ regId: 'reg-1', seedWeight: 800 }, { regId: 'reg-2', seedWeight: null }], 'actor');
    expect(prismaMock.tournamentRegistration.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'reg-1' },
        data: { captainRankPoints: null, partnerRankPoints: null, seedWeight: 800 },
      }),
    );
    expect(prismaMock.tournamentRegistration.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'reg-2' },
        data: { captainRankPoints: null, partnerRankPoints: null, seedWeight: null },
      }),
    );
  });

  it('recalcule le poids depuis la somme des classements dès que les deux sont connus (écrase le poids manuel)', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'NONE' }) as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    // le capitaine était déjà connu (300) et le poids manuel valait 800 ; on complète le coéquipier
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue(
      { seedWeight: 800, captainRankPoints: 300, partnerRankPoints: null } as any,
    );
    await svc.updateSeedWeights('club-demo', 't1', [{ regId: 'reg-1', partnerRankPoints: 400 }], 'actor');
    expect(prismaMock.tournamentRegistration.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'reg-1' },
        data: { captainRankPoints: 300, partnerRankPoints: 400, seedWeight: 700 },
      }),
    );
  });

  it('ignore silencieusement un regId qui n’appartient pas au tournoi', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'NONE' }) as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.tournamentRegistration.findFirst.mockResolvedValue(null as any);
    await svc.updateSeedWeights('club-demo', 't1', [{ regId: 'ghost', seedWeight: 1 }], 'actor');
    expect(prismaMock.tournamentRegistration.update).not.toHaveBeenCalled();
  });

  it('refuse pendant RUNNING (DRAW_RUNNING) et un poids/classement invalide (VALIDATION_ERROR)', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'RUNNING' }) as any);
    await expect(svc.updateSeedWeights('club-demo', 't1', [{ regId: 'r', seedWeight: 1 }], 'actor')).rejects.toThrow('DRAW_RUNNING');
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament() as any);
    await expect(svc.updateSeedWeights('club-demo', 't1', [{ regId: 'r', seedWeight: -5 }], 'actor')).rejects.toThrow('VALIDATION_ERROR');
    await expect(svc.updateSeedWeights('club-demo', 't1', [{ regId: 'r', seedWeight: 1.5 }], 'actor')).rejects.toThrow('VALIDATION_ERROR');
    await expect(svc.updateSeedWeights('club-demo', 't1', [{ regId: 'r', captainRankPoints: -1 }], 'actor')).rejects.toThrow('VALIDATION_ERROR');
  });
});

describe('TournamentDrawService.setScoreFormat', () => {
  let svc: TournamentDrawService;
  beforeEach(() => {
    jest.clearAllMocks();
    svc = new TournamentDrawService();
  });

  it('modifie le format de score du tournoi', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'NONE' }) as any);
    await svc.setScoreFormat('club-demo', 't1', 'D1', 'actor');
    expect(prismaMock.tournament.update).toHaveBeenCalledWith({
      where: { id: 't1' },
      data: { scoreFormat: 'D1' },
    });
  });

  it('refuse une chaîne inconnue ou une valeur non-chaîne (SCORE_FORMAT_INVALID)', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'COMPOSING' }) as any);
    await expect(svc.setScoreFormat('club-demo', 't1', 'BEST_OF_5', 'actor')).rejects.toThrow('SCORE_FORMAT_INVALID');
    await expect(svc.setScoreFormat('club-demo', 't1', 42, 'actor')).rejects.toThrow('SCORE_FORMAT_INVALID');
    await expect(svc.setScoreFormat('club-demo', 't1', null, 'actor')).rejects.toThrow('SCORE_FORMAT_INVALID');
    expect(prismaMock.tournament.update).not.toHaveBeenCalled();
  });

  it('refuse dès que le tableau est lancé (DRAW_RUNNING)', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'RUNNING' }) as any);
    await expect(svc.setScoreFormat('club-demo', 't1', 'D1', 'actor')).rejects.toThrow('DRAW_RUNNING');
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'COMPLETED' }) as any);
    await expect(svc.setScoreFormat('club-demo', 't1', 'D1', 'actor')).rejects.toThrow('DRAW_RUNNING');
    expect(prismaMock.tournament.update).not.toHaveBeenCalled();
  });
});

describe('TournamentDrawService.swapSlots', () => {
  let svc: TournamentDrawService;
  beforeEach(() => {
    jest.clearAllMocks();
    svc = new TournamentDrawService();
  });

  it('échange deux équipes réelles du tour 1', async () => {
    const { rows } = await composeAndCaptureRows(svc, 4); // 4 équipes : aucun bye
    jest.clearAllMocks();
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'COMPOSING' }) as any);
    prismaMock.tournamentMatch.findMany.mockResolvedValue(rows as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);

    const [m1, m2] = rows.filter((r) => r.round === 1);
    const before1 = m1.teamARegistrationId;
    const before2 = m2.teamBRegistrationId;
    await svc.swapSlots('club-demo', 't1', 'actor', { matchId: m1.id, slot: 1 }, { matchId: m2.id, slot: 2 });

    expect(prismaMock.tournamentMatch.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: m1.id }, data: expect.objectContaining({ teamARegistrationId: before2 }) }),
    );
    expect(prismaMock.tournamentMatch.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: m2.id }, data: expect.objectContaining({ teamBRegistrationId: before1 }) }),
    );
  });

  it('refuse hors COMPOSING (DRAW_NOT_COMPOSING) et sur un bye (VALIDATION_ERROR)', async () => {
    const { rows } = await composeAndCaptureRows(svc, 12); // 12 équipes : 4 byes
    jest.clearAllMocks();
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'NONE' }) as any);
    await expect(svc.swapSlots('club-demo', 't1', 'actor', { matchId: 'x', slot: 1 }, { matchId: 'y', slot: 1 }))
      .rejects.toThrow('DRAW_NOT_COMPOSING');

    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'COMPOSING' }) as any);
    prismaMock.tournamentMatch.findMany.mockResolvedValue(rows as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    const byeMatch = rows.find((r) => r.round === 1 && r.teamBBye)!;
    const realMatch = rows.find((r) => r.round === 1 && !r.teamABye && !r.teamBBye)!;
    await expect(
      svc.swapSlots('club-demo', 't1', 'actor', { matchId: byeMatch.id, slot: 2 }, { matchId: realMatch.id, slot: 1 }),
    ).rejects.toThrow('VALIDATION_ERROR');
  });
});

describe('TournamentDrawService.startDraw', () => {
  let svc: TournamentDrawService;
  beforeEach(() => {
    jest.clearAllMocks();
    svc = new TournamentDrawService();
  });

  it('propage les walkovers des TS exemptées et passe RUNNING (journal DRAW_START)', async () => {
    const { rows, config } = await composeAndCaptureRows(svc, 12);
    jest.clearAllMocks();
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'COMPOSING', drawConfig: config }) as any);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue(registrations(12) as any);
    prismaMock.tournamentMatch.findMany.mockResolvedValue(rows as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);

    await svc.startDraw('club-demo', 't1', 'actor');

    applyMatchUpdates(rows);
    // les 4 matchs à bye du tour 1 sont résolus sans score (walkover)
    const walkovers = rows.filter((r) => r.round === 1 && (r.teamABye || r.teamBBye));
    expect(walkovers).toHaveLength(4);
    for (const m of walkovers) {
      expect(m.winner).not.toBeNull();
      expect(m.sets).toBeNull();
    }
    // les TS exemptées sont entrées au tour 2
    const r2Teams = rows.filter((r) => r.round === 2 && r.bracketFrom === 1)
      .flatMap((r) => [r.teamARegistrationId, r.teamBRegistrationId])
      .filter(Boolean);
    expect(r2Teams.length).toBeGreaterThanOrEqual(4);
    expect(prismaMock.tournament.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ drawStatus: 'RUNNING' }) }),
    );
    expect(prismaMock.tournamentLogEntry.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ kind: 'DRAW_START' }) }),
    );
  });

  it('refuse si la composition est périmée (DRAW_STALE)', async () => {
    const { rows, config } = await composeAndCaptureRows(svc, 12);
    jest.clearAllMocks();
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'COMPOSING', drawConfig: config }) as any);
    // une inscription a changé depuis la composition (reg-13 remplace reg-1)
    const regs = registrations(13).slice(1);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue(regs as any);
    prismaMock.tournamentMatch.findMany.mockResolvedValue(rows as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    await expect(svc.startDraw('club-demo', 't1', 'actor')).rejects.toThrow('DRAW_STALE');
  });

  it('refuse hors COMPOSING (DRAW_NOT_COMPOSING)', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'NONE' }) as any);
    await expect(svc.startDraw('club-demo', 't1', 'actor')).rejects.toThrow('DRAW_NOT_COMPOSING');
  });
});

describe('TournamentDrawService.discardDraw / resetDraw', () => {
  let svc: TournamentDrawService;
  beforeEach(() => {
    jest.clearAllMocks();
    svc = new TournamentDrawService();
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
  });

  it('discardDraw : COMPOSING → NONE, matchs supprimés, config effacée', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'COMPOSING' }) as any);
    await svc.discardDraw('club-demo', 't1', 'actor');
    expect(prismaMock.tournamentMatch.deleteMany).toHaveBeenCalledWith({ where: { tournamentId: 't1' } });
    expect(prismaMock.tournament.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ drawStatus: 'NONE', drawConfig: expect.anything() }) }),
    );
  });

  it('resetDraw : RUNNING → COMPOSING, résultats effacés, slots des tours ≥ 2 vidés', async () => {
    const svc2 = new TournamentDrawService();
    const { rows, config } = await composeAndCaptureRows(svc2, 4);
    jest.clearAllMocks();
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'RUNNING', drawConfig: config }) as any);
    prismaMock.tournamentMatch.findMany.mockResolvedValue(rows as any);
    await svc.resetDraw('club-demo', 't1', 'actor');
    expect(prismaMock.tournamentMatch.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tournamentId: 't1' },
        data: expect.objectContaining({ sets: expect.anything(), winner: null, forfeitTeam: null, playedAt: null }),
      }),
    );
    expect(prismaMock.tournament.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ drawStatus: 'COMPOSING' }) }),
    );
  });

  it('resetDraw hors RUNNING/COMPLETED → DRAW_NOT_RUNNING', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'COMPOSING' }) as any);
    await expect(svc.resetDraw('club-demo', 't1', 'actor')).rejects.toThrow('DRAW_NOT_RUNNING');
  });
});

describe('TournamentDrawService.enterScore', () => {
  let svc: TournamentDrawService;
  let rows: any[];
  let config: any;

  /** Base : 4 équipes (aucun bye), tableau lancé. */
  beforeEach(async () => {
    jest.clearAllMocks();
    svc = new TournamentDrawService();
    ({ rows, config } = await composeAndCaptureRows(svc, 4));
    jest.clearAllMocks();
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'RUNNING', drawConfig: config }) as any);
    prismaMock.tournamentMatch.findMany.mockResolvedValue(rows as any);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue(registrations(4) as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
  });

  const semi = () => rows.find((r) => r.round === 1 && r.position === 1)!;

  it('saisit un score : résultat + playedAt persistés, vainqueur propagé, journal SCORE', async () => {
    await svc.enterScore('club-demo', 't1', semi().id, { sets: [[6, 3], [6, 4]], winner: 1 }, 'actor');
    applyMatchUpdates(rows);
    expect(semi().sets).toEqual([[6, 3], [6, 4]]);
    expect(semi().winner).toBe(1);
    expect(semi().playedAt).not.toBeNull();
    const finale = rows.find((r) => r.winnerRank === 1)!;
    expect([finale.teamARegistrationId, finale.teamBRegistrationId]).toContain(semi().teamARegistrationId);
    expect(prismaMock.tournamentLogEntry.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ kind: 'SCORE' }) }),
    );
  });

  it('forfait : winner imposé à l’autre équipe, sets facultatifs', async () => {
    await svc.enterScore('club-demo', 't1', semi().id, { winner: 2, forfeitTeam: 1 }, 'actor');
    applyMatchUpdates(rows);
    expect(semi().forfeitTeam).toBe(1);
    expect(semi().winner).toBe(2);
    await expect(
      svc.enterScore('club-demo', 't1', semi().id, { winner: 1, forfeitTeam: 1 }, 'actor'),
    ).rejects.toThrow('VALIDATION_ERROR');
  });

  it('valide les manches (1..3 manches d’entiers 0..99, winner ∈ {1,2})', async () => {
    await expect(svc.enterScore('club-demo', 't1', semi().id, { sets: [], winner: 1 }, 'actor')).rejects.toThrow('VALIDATION_ERROR');
    await expect(svc.enterScore('club-demo', 't1', semi().id, { sets: [[6, 3]], winner: 3 }, 'actor')).rejects.toThrow('VALIDATION_ERROR');
    await expect(svc.enterScore('club-demo', 't1', semi().id, { sets: [[6, 100]], winner: 1 }, 'actor')).rejects.toThrow('VALIDATION_ERROR');
    await expect(svc.enterScore('club-demo', 't1', semi().id, { winner: 1 }, 'actor')).rejects.toThrow('VALIDATION_ERROR');
  });

  it('refuse un match dont les équipes ne sont pas connues (MATCH_NOT_READY) et un match inconnu (MATCH_NOT_FOUND)', async () => {
    const finale = rows.find((r) => r.winnerRank === 1)!;
    await expect(svc.enterScore('club-demo', 't1', finale.id, { sets: [[6, 3], [6, 4]], winner: 1 }, 'actor')).rejects.toThrow('MATCH_NOT_READY');
    await expect(svc.enterScore('club-demo', 't1', 'nope', { sets: [[6, 3], [6, 4]], winner: 1 }, 'actor')).rejects.toThrow('MATCH_NOT_FOUND');
  });

  it('refuse un walkover (MATCH_IS_BYE)', async () => {
    const svc2 = new TournamentDrawService();
    jest.clearAllMocks();
    const captured = await composeAndCaptureRows(svc2, 12);
    jest.clearAllMocks();
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'RUNNING', drawConfig: captured.config }) as any);
    prismaMock.tournamentMatch.findMany.mockResolvedValue(captured.rows as any);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue(registrations(12) as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    const bye = captured.rows.find((r) => r.round === 1 && (r.teamABye || r.teamBBye))!;
    await expect(svc.enterScore('club-demo', 't1', bye.id, { sets: [[6, 0], [6, 1]], winner: 1 }, 'actor')).rejects.toThrow('MATCH_IS_BYE');
  });

  it('refuse hors RUNNING/COMPLETED (DRAW_NOT_RUNNING)', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'COMPOSING' }) as any);
    await expect(svc.enterScore('club-demo', 't1', 'm', { sets: [[6, 3]], winner: 1 }, 'actor')).rejects.toThrow('DRAW_NOT_RUNNING');
  });

  it('correction de manches sans changement de vainqueur : libre, même avec l’aval scoré', async () => {
    await svc.enterScore('club-demo', 't1', semi().id, { sets: [[6, 3], [6, 4]], winner: 1 }, 'actor');
    applyMatchUpdates(rows);
    const other = rows.find((r) => r.round === 1 && r.position === 2)!;
    await svc.enterScore('club-demo', 't1', other.id, { sets: [[6, 2], [6, 1]], winner: 1 }, 'actor');
    applyMatchUpdates(rows);
    const finale = rows.find((r) => r.winnerRank === 1)!;
    await svc.enterScore('club-demo', 't1', finale.id, { sets: [[7, 5], [4, 6]], winner: 2 }, 'actor');
    applyMatchUpdates(rows);
    // correction de la demie SANS changer le vainqueur → OK
    await svc.enterScore('club-demo', 't1', semi().id, { sets: [[6, 4], [6, 2]], winner: 1 }, 'actor');
    applyMatchUpdates(rows);
    expect(semi().sets).toEqual([[6, 4], [6, 2]]);
  });

  it('changement de vainqueur avec un résultat humain en aval → DOWNSTREAM_SCORED', async () => {
    await svc.enterScore('club-demo', 't1', semi().id, { sets: [[6, 3], [6, 4]], winner: 1 }, 'actor');
    applyMatchUpdates(rows);
    const other = rows.find((r) => r.round === 1 && r.position === 2)!;
    await svc.enterScore('club-demo', 't1', other.id, { sets: [[6, 2], [6, 1]], winner: 1 }, 'actor');
    applyMatchUpdates(rows);
    const finale = rows.find((r) => r.winnerRank === 1)!;
    await svc.enterScore('club-demo', 't1', finale.id, { sets: [[7, 5], [4, 6]], winner: 2 }, 'actor');
    applyMatchUpdates(rows);
    await expect(
      svc.enterScore('club-demo', 't1', semi().id, { sets: [[3, 6], [4, 6]], winner: 2 }, 'actor'),
    ).rejects.toThrow('DOWNSTREAM_SCORED');
  });

  it('dernier match scoré → drawStatus COMPLETED', async () => {
    for (const m of rows.filter((r) => r.round === 1)) {
      await svc.enterScore('club-demo', 't1', m.id, { sets: [[6, 3], [6, 4]], winner: 1 }, 'actor');
      applyMatchUpdates(rows);
    }
    for (const m of rows.filter((r) => r.round === 2)) {
      await svc.enterScore('club-demo', 't1', m.id, { sets: [[6, 3], [6, 4]], winner: 1 }, 'actor');
      applyMatchUpdates(rows);
    }
    expect(prismaMock.tournament.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ drawStatus: 'COMPLETED' }) }),
    );
  });
});

describe('TournamentDrawService.clearScore', () => {
  let svc: TournamentDrawService;
  let rows: any[];
  let config: any;

  beforeEach(async () => {
    jest.clearAllMocks();
    svc = new TournamentDrawService();
    const captured = await composeAndCaptureRows(svc, 4);
    rows = captured.rows;
    config = captured.config;
    jest.clearAllMocks();
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'RUNNING', drawConfig: captured.config }) as any);
    prismaMock.tournamentMatch.findMany.mockResolvedValue(rows as any);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue(registrations(4) as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    // demi 1 + demi 2 + finale scorées
    for (const m of rows.filter((r) => r.round === 1)) {
      await svc.enterScore('club-demo', 't1', m.id, { sets: [[6, 3], [6, 4]], winner: 1 }, 'actor');
      applyMatchUpdates(rows);
    }
    const finale = rows.find((r) => r.winnerRank === 1)!;
    await svc.enterScore('club-demo', 't1', finale.id, { sets: [[7, 6], [4, 6]], winner: 1 }, 'actor');
    applyMatchUpdates(rows);
    jest.clearAllMocks();
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'RUNNING', drawConfig: captured.config }) as any);
    prismaMock.tournamentMatch.findMany.mockResolvedValue(rows as any);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue(registrations(4) as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
  });

  it('refuse sans resetDownstream quand un résultat humain existe en aval', async () => {
    const semi = rows.find((r) => r.round === 1 && r.position === 1)!;
    await expect(svc.clearScore('club-demo', 't1', semi.id, {}, 'actor')).rejects.toThrow('DOWNSTREAM_SCORED');
  });

  it('cascade avec resetDownstream : efface l’aval humain et journalise le compte', async () => {
    const semi = rows.find((r) => r.round === 1 && r.position === 1)!;
    await svc.clearScore('club-demo', 't1', semi.id, { resetDownstream: true }, 'actor');
    applyMatchUpdates(rows);
    const finale = rows.find((r) => r.winnerRank === 1)!;
    expect(semi.winner).toBeNull();
    expect(finale.winner).toBeNull();
    expect(prismaMock.tournamentLogEntry.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ kind: 'SCORE_CLEAR', data: expect.objectContaining({ clearedCount: 1 }) }) }),
    );
  });

  it('effacer la finale (aucun aval) repasse un tableau COMPLETED en RUNNING', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'COMPLETED', drawConfig: config }) as any);
    const finale = rows.find((r) => r.winnerRank === 1)!;
    await svc.clearScore('club-demo', 't1', finale.id, {}, 'actor');
    expect(prismaMock.tournament.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ drawStatus: 'RUNNING' }) }),
    );
  });
});

describe('TournamentDrawService.startMatch', () => {
  let svc: TournamentDrawService;

  /** Match du tour 1, deux équipes connues, pas encore lancé ni scoré. */
  const readyRow = (overrides: Record<string, unknown> = {}) => ({
    id: 'm1',
    label: 'Demi 1',
    winner: null,
    startedAt: null,
    teamARegistrationId: 'reg-1',
    teamBRegistrationId: 'reg-2',
    teamABye: false,
    teamBBye: false,
    ...overrides,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    svc = new TournamentDrawService();
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'RUNNING' }) as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
  });

  it('lance un match prêt : startedAt + courtLabel persistés, journal MATCH_START', async () => {
    prismaMock.tournamentMatch.findFirst.mockResolvedValue(readyRow() as any);
    await svc.startMatch('club-demo', 't1', 'm1', 'Court 2', 'actor');
    expect(prismaMock.tournamentMatch.update).toHaveBeenCalledWith({
      where: { id: 'm1' },
      data: { startedAt: expect.any(Date), courtLabel: 'Court 2' },
    });
    expect(prismaMock.tournamentLogEntry.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          kind: 'MATCH_START',
          data: expect.objectContaining({ matchLabel: 'Demi 1', courtLabel: 'Court 2' }),
        }),
      }),
    );
  });

  it('accepte un terrain vide (null) et rogne/normalise la chaîne', async () => {
    prismaMock.tournamentMatch.findFirst.mockResolvedValue(readyRow() as any);
    await svc.startMatch('club-demo', 't1', 'm1', '  Court 5  ', 'actor');
    expect(prismaMock.tournamentMatch.update).toHaveBeenCalledWith({
      where: { id: 'm1' },
      data: { startedAt: expect.any(Date), courtLabel: 'Court 5' },
    });
  });

  it('annonce un terrain SANS lancer le match, et sait retirer l’annonce', async () => {
    prismaMock.tournamentMatch.findFirst.mockResolvedValue(readyRow() as any);
    await svc.announceCourt('club-demo', 't1', 'm1', ' 3 ');
    expect(prismaMock.tournamentMatch.update).toHaveBeenCalledWith({ where: { id: 'm1' }, data: { courtLabel: '3' } });
    await svc.announceCourt('club-demo', 't1', 'm1', null);
    expect(prismaMock.tournamentMatch.update).toHaveBeenLastCalledWith({ where: { id: 'm1' }, data: { courtLabel: null } });
  });

  it.each([
    [{ startedAt: new Date() }, 'MATCH_ALREADY_STARTED'], [{ winner: 1 }, 'MATCH_ALREADY_SCORED'],
    [{ teamBRegistrationId: null }, 'MATCH_NOT_READY'], [{ teamABye: true }, 'MATCH_IS_BYE'],
  ])('n’annonce pas de terrain : %p → %s', async (over, code) => {
    prismaMock.tournamentMatch.findFirst.mockResolvedValue(readyRow(over) as any);
    await expect(svc.announceCourt('club-demo', 't1', 'm1', '3')).rejects.toThrow(code);
    expect(prismaMock.tournamentMatch.update).not.toHaveBeenCalled();
  });

  it('refuse un match inconnu (MATCH_NOT_FOUND)', async () => {
    prismaMock.tournamentMatch.findFirst.mockResolvedValue(null);
    await expect(svc.startMatch('club-demo', 't1', 'nope', null, 'actor')).rejects.toThrow('MATCH_NOT_FOUND');
  });

  it('refuse un walkover (MATCH_IS_BYE)', async () => {
    prismaMock.tournamentMatch.findFirst.mockResolvedValue(readyRow({ teamABye: true }) as any);
    await expect(svc.startMatch('club-demo', 't1', 'm1', null, 'actor')).rejects.toThrow('MATCH_IS_BYE');
  });

  it('refuse un match déjà scoré (MATCH_ALREADY_SCORED)', async () => {
    prismaMock.tournamentMatch.findFirst.mockResolvedValue(readyRow({ winner: 1 }) as any);
    await expect(svc.startMatch('club-demo', 't1', 'm1', null, 'actor')).rejects.toThrow('MATCH_ALREADY_SCORED');
  });

  it('refuse un match dont une équipe manque (MATCH_NOT_READY)', async () => {
    prismaMock.tournamentMatch.findFirst.mockResolvedValue(readyRow({ teamBRegistrationId: null }) as any);
    await expect(svc.startMatch('club-demo', 't1', 'm1', null, 'actor')).rejects.toThrow('MATCH_NOT_READY');
  });

  it('refuse un match déjà lancé (MATCH_ALREADY_STARTED)', async () => {
    prismaMock.tournamentMatch.findFirst.mockResolvedValue(readyRow({ startedAt: new Date() }) as any);
    await expect(svc.startMatch('club-demo', 't1', 'm1', null, 'actor')).rejects.toThrow('MATCH_ALREADY_STARTED');
  });

  it('refuse hors RUNNING/COMPLETED (DRAW_NOT_RUNNING)', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'COMPOSING' }) as any);
    await expect(svc.startMatch('club-demo', 't1', 'm1', null, 'actor')).rejects.toThrow('DRAW_NOT_RUNNING');
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'NONE' }) as any);
    await expect(svc.startMatch('club-demo', 't1', 'm1', null, 'actor')).rejects.toThrow('DRAW_NOT_RUNNING');
    expect(prismaMock.tournamentMatch.update).not.toHaveBeenCalled();
  });
});

describe('TournamentDrawService.unstartMatch', () => {
  let svc: TournamentDrawService;

  beforeEach(() => {
    jest.clearAllMocks();
    svc = new TournamentDrawService();
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'RUNNING' }) as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
  });

  it('annule le lancement : startedAt/courtLabel remis à null, journal MATCH_UNSTART', async () => {
    prismaMock.tournamentMatch.findFirst.mockResolvedValue(
      { id: 'm1', label: 'Demi 1', winner: null } as any,
    );
    await svc.unstartMatch('club-demo', 't1', 'm1', 'actor');
    expect(prismaMock.tournamentMatch.update).toHaveBeenCalledWith({
      where: { id: 'm1' },
      data: { startedAt: null, courtLabel: null },
    });
    expect(prismaMock.tournamentLogEntry.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ kind: 'MATCH_UNSTART', data: expect.objectContaining({ matchLabel: 'Demi 1' }) }),
      }),
    );
  });

  it('refuse un match inconnu (MATCH_NOT_FOUND)', async () => {
    prismaMock.tournamentMatch.findFirst.mockResolvedValue(null);
    await expect(svc.unstartMatch('club-demo', 't1', 'nope', 'actor')).rejects.toThrow('MATCH_NOT_FOUND');
  });

  it('refuse un match déjà scoré (MATCH_ALREADY_SCORED) : ne touche jamais au score', async () => {
    prismaMock.tournamentMatch.findFirst.mockResolvedValue(
      { id: 'm1', label: 'Demi 1', winner: 1 } as any,
    );
    await expect(svc.unstartMatch('club-demo', 't1', 'm1', 'actor')).rejects.toThrow('MATCH_ALREADY_SCORED');
    expect(prismaMock.tournamentMatch.update).not.toHaveBeenCalled();
  });
});

describe('TournamentDrawService.getDraw', () => {
  let svc: TournamentDrawService;
  beforeEach(() => {
    jest.clearAllMocks();
    svc = new TournamentDrawService();
  });

  it('NONE : renvoie les inscriptions occupantes pour le composeur, sans matchs', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament() as any);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue(registrations(6) as any);
    prismaMock.playerRating.findMany.mockResolvedValue([{ userId: 'cap-1', rating: 1800 }] as any);
    const view = await svc.getDraw('club-demo', 't1');
    expect(view.drawStatus).toBe('NONE');
    expect(view.matches).toEqual([]);
    expect(view.registrations).toHaveLength(6);
    expect(view.compositionStale).toBe(false);
    // moyenne de paire : (1800 + 1500 par défaut) / 2
    const r1 = view.registrations.find((r) => r.regId === 'reg-1')!;
    expect(r1.avgRating).toBe(1650);
  });

  it('COMPOSING : matchs projetés avec noms + graine, staleness détectée', async () => {
    const svc2 = new TournamentDrawService();
    const { rows, config } = await composeAndCaptureRows(svc2, 4);
    jest.clearAllMocks();
    prismaMock.tournament.findFirst.mockResolvedValue(drawTournament({ drawStatus: 'COMPOSING', drawConfig: config }) as any);
    // reg-5 a remplacé reg-1 depuis la composition → stale
    const regs = registrations(5).slice(1);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue(regs as any);
    prismaMock.playerRating.findMany.mockResolvedValue([] as any);
    prismaMock.tournamentMatch.findMany.mockResolvedValue(rows as any);
    const view = await svc.getDraw('club-demo', 't1');
    expect(view.compositionStale).toBe(true);
    expect(view.matches).toHaveLength(4);
    expect(view.rounds).toBe(2);
    const withTeam = view.matches.find((m) => m.round === 1 && m.teamA);
    expect(withTeam!.teamA!.players).toHaveLength(2);
    expect(withTeam!.teamA!.seed).toBeGreaterThanOrEqual(1);
  });

  it('projette le format de score, les classements des joueurs et l’horaire/terrain d’un match', async () => {
    const svc2 = new TournamentDrawService();
    const { rows, config } = await composeAndCaptureRows(svc2, 4);
    jest.clearAllMocks();
    prismaMock.tournament.findFirst.mockResolvedValue(
      drawTournament({ drawStatus: 'COMPOSING', drawConfig: config, scoreFormat: 'D1' }) as any,
    );
    // reg-2 porte des classements distincts pour les deux joueurs du binôme
    const regs = registrations(4, { 'reg-2': { captainRankPoints: 450, partnerRankPoints: 380 } });
    prismaMock.tournamentRegistration.findMany.mockResolvedValue(regs as any);
    prismaMock.playerRating.findMany.mockResolvedValue([] as any);
    const startedAt = new Date('2026-08-01T10:15:00Z');
    rows[0].startedAt = startedAt;
    rows[0].courtLabel = 'Court 3';
    prismaMock.tournamentMatch.findMany.mockResolvedValue(rows as any);

    const view = await svc.getDraw('club-demo', 't1');

    expect(view.tournament.scoreFormat).toBe('D1');
    const withPoints = view.registrations.find((r) => r.regId === 'reg-2')!;
    expect(withPoints.captainRankPoints).toBe(450);
    expect(withPoints.partnerRankPoints).toBe(380);
    const startedMatch = view.matches.find((m) => m.id === rows[0].id)!;
    expect(startedMatch.startedAt).toEqual(startedAt);
    expect(startedMatch.courtLabel).toBe('Court 3');
  });
});

describe('TournamentDrawService.getPublicDraw', () => {
  let svc: TournamentDrawService;
  beforeEach(() => {
    jest.clearAllMocks();
    svc = new TournamentDrawService();
  });

  /** Monte un tournoi RUNNING avec ses matchs composés (4 équipes). */
  async function publicSetup(overrides: Record<string, unknown> = {}) {
    const helper = new TournamentDrawService();
    const { rows, config } = await composeAndCaptureRows(helper, 4);
    jest.clearAllMocks();
    prismaMock.tournament.findUnique.mockResolvedValue({
      id: 't1', name: 'P100 du club', category: 'P100', gender: 'MEN',
      startTime: new Date('2026-08-01T09:00:00Z'), status: 'PUBLISHED', drawStatus: 'RUNNING',
      drawConfig: config, club: { name: 'Padel Arena', slug: 'padel-arena-paris' },
      ...overrides,
    } as any);
    prismaMock.tournamentMatch.findMany.mockResolvedValue(rows as any);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue(registrations(4) as any);
    return rows;
  }

  it('NONE → DRAW_NOT_AVAILABLE (rien de tiré, rien à montrer)', async () => {
    await publicSetup({ drawStatus: 'NONE' });
    await expect(svc.getPublicDraw('t1')).rejects.toThrow('DRAW_NOT_AVAILABLE');
  });

  it('COMPOSING : fermé par défaut (DAY_OF), public quand le J/A choisit « dès le tirage »', async () => {
    await publicSetup({ drawStatus: 'COMPOSING' });
    await expect(svc.getPublicDraw('t1')).rejects.toThrow('DRAW_NOT_AVAILABLE');
    await publicSetup({ drawStatus: 'COMPOSING', drawVisibility: 'OPEN' });
    await expect(svc.getPublicDraw('t1')).resolves.toMatchObject({ drawStatus: 'COMPOSING' });
  });

  it('tableau « jamais » public : refusé même lancé', async () => {
    await publicSetup({ drawStatus: 'RUNNING', drawVisibility: 'NEVER' });
    await expect(svc.getPublicDraw('t1')).rejects.toThrow('DRAW_NOT_AVAILABLE');
  });

  it('DRAFT → TOURNAMENT_NOT_FOUND ; CANCELLED → DRAW_NOT_AVAILABLE', async () => {
    await publicSetup({ status: 'DRAFT' });
    await expect(svc.getPublicDraw('t1')).rejects.toThrow('TOURNAMENT_NOT_FOUND');
    await publicSetup({ status: 'CANCELLED' });
    await expect(svc.getPublicDraw('t1')).rejects.toThrow('DRAW_NOT_AVAILABLE');
  });

  it('RUNNING : noms seuls — aucun identifiant sensible dans le payload', async () => {
    await publicSetup();
    const view = await svc.getPublicDraw('t1');
    expect(view.drawStatus).toBe('RUNNING');
    expect(view.matches).toHaveLength(4);
    const flat = JSON.stringify(view);
    expect(flat).not.toContain('reg-');
    expect(flat).not.toContain('cap-');
    expect(flat).not.toContain('userId');
    const team = view.matches.map((m: any) => m.teamA ?? m.teamB).find(Boolean);
    expect(Object.keys(team).sort()).toEqual(['players', 'seed']);
    expect(team.players).toHaveLength(2);
  });

  it('projette le format de score et l’horaire/terrain d’un match sur la fiche publique', async () => {
    const rows = await publicSetup({ scoreFormat: 'D1' });
    const startedAt = new Date('2026-08-01T10:15:00Z');
    rows[0].startedAt = startedAt;
    rows[0].courtLabel = 'Court 3';
    prismaMock.tournamentMatch.findMany.mockResolvedValue(rows as any);

    const view = await svc.getPublicDraw('t1');

    expect(view.tournament.scoreFormat).toBe('D1');
    const startedMatch = view.matches.find((m: any) => m.id === rows[0].id)!;
    expect(startedMatch.startedAt).toEqual(startedAt);
    expect(startedMatch.courtLabel).toBe('Court 3');
  });
});
