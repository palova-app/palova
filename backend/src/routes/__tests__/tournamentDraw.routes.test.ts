import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';

// --- Mock ciblé : TournamentDrawService (cœur partagé, instancié par clubs.ts, admin.ts, tournaments.ts) ---
const getDraw = jest.fn(), updateSeedWeights = jest.fn(), composeDraw = jest.fn(),
  swapSlots = jest.fn(), startDraw = jest.fn(), discardDraw = jest.fn(), resetDraw = jest.fn(),
  enterScore = jest.fn(), clearScore = jest.fn(), getPublicDraw = jest.fn(),
  setScoreFormat = jest.fn(), startMatch = jest.fn(), unstartMatch = jest.fn();
jest.mock('../../services/tournamentDraw/tournamentDraw.service', () => ({
  TournamentDrawService: jest.fn().mockImplementation(() => ({
    getDraw, updateSeedWeights, composeDraw, swapSlots, startDraw, discardDraw, resetDraw,
    enterScore, clearScore, getPublicDraw, setScoreFormat, startMatch, unstartMatch,
  })),
}));

// --- Mock ciblé : les gates J/A de TournamentService (posés par les routes clubs.ts) ---
const resolveReferee = jest.fn(), assertRefereeOwnsTournament = jest.fn();
jest.mock('../../services/tournament/tournament.service', () => ({
  TournamentService: jest.fn().mockImplementation(() => ({
    resolveReferee, assertRefereeOwnsTournament,
    listPublicByClubSlug: jest.fn().mockResolvedValue([]),
  })),
}));

// --- Mock ciblé : ensureActiveMembership (résout le club + adhésion, porte J/A) ---
jest.mock('../../services/club/membership', () => ({
  ensureActiveMembership: jest.fn().mockResolvedValue({ id: 'club-1' }),
}));

import app from '../../app';

const SECRET = process.env.JWT_SECRET!;
if (!SECRET) throw new Error('JWT_SECRET manquant');
const token = jwt.sign({ id: 'u-ref', email: 'r@x.fr' }, SECRET, { expiresIn: '1h' });
const auth = { Authorization: `Bearer ${token}` };
const refBase = '/api/clubs/demo/me/referee/tournaments/t1';
const staffBase = '/api/clubs/club-1/admin/tournaments/t1';

beforeEach(() => {
  jest.clearAllMocks();
  resolveReferee.mockResolvedValue(true);
  assertRefereeOwnsTournament.mockResolvedValue(undefined);
});

describe('tableaux TMC — routes J/A (clubs.ts)', () => {
  it('GET /draw — 403 NOT_A_REFEREE sans la facette, service jamais appelé', async () => {
    resolveReferee.mockResolvedValue(false);
    const res = await request(app).get(`${refBase}/draw`).set(auth);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('NOT_A_REFEREE');
    expect(getDraw).not.toHaveBeenCalled();
  });

  it('GET /draw — 403 TOURNAMENT_NOT_YOURS pour le tournoi d’un autre J/A', async () => {
    assertRefereeOwnsTournament.mockRejectedValue(new Error('TOURNAMENT_NOT_YOURS'));
    const res = await request(app).get(`${refBase}/draw`).set(auth);
    expect(res.status).toBe(403);
    expect(getDraw).not.toHaveBeenCalled();
  });

  it('GET /draw — délègue au cœur (clubId, tournamentId)', async () => {
    getDraw.mockResolvedValue({ drawStatus: 'NONE', registrations: [] });
    const res = await request(app).get(`${refBase}/draw`).set(auth);
    expect(res.status).toBe(200);
    expect(getDraw).toHaveBeenCalledWith('club-1', 't1');
  });

  it('POST /draw/compose — 400 sur un mode inconnu, service jamais appelé', async () => {
    const res = await request(app).post(`${refBase}/draw/compose`).set(auth).send({ mode: 'CHAOS' });
    expect(res.status).toBe(400);
    expect(composeDraw).not.toHaveBeenCalled();
  });

  it('POST /draw/compose — compose puis renvoie l’état complet', async () => {
    composeDraw.mockResolvedValue(undefined);
    getDraw.mockResolvedValue({ drawStatus: 'COMPOSING' });
    const res = await request(app).post(`${refBase}/draw/compose`).set(auth).send({ mode: 'SEEDED' });
    expect(res.status).toBe(200);
    // `seedCount: null` = « pas de consigne », le moteur prendra le nombre fédéral.
    expect(composeDraw).toHaveBeenCalledWith('club-1', 't1', 'u-ref', { mode: 'SEEDED', seedCount: null });
    expect(res.body).toEqual({ drawStatus: 'COMPOSING' });
  });

  it('POST /draw/compose — transmet le nombre de têtes de série demandé', async () => {
    composeDraw.mockResolvedValue(undefined);
    getDraw.mockResolvedValue({ drawStatus: 'COMPOSING' });
    await request(app).post(`${refBase}/draw/compose`).set(auth).send({ mode: 'SEEDED', seedCount: 4 });
    expect(composeDraw).toHaveBeenCalledWith('club-1', 't1', 'u-ref', { mode: 'SEEDED', seedCount: 4 });
  });

  it('POST /draw/compose — une consigne difforme est ignorée, pas transmise', async () => {
    // Le J/A ne doit pas perdre son tirage parce qu'un client a envoyé « 4 » en chaîne.
    composeDraw.mockResolvedValue(undefined);
    getDraw.mockResolvedValue({ drawStatus: 'COMPOSING' });
    await request(app).post(`${refBase}/draw/compose`).set(auth).send({ mode: 'SEEDED', seedCount: 'quatre' });
    expect(composeDraw).toHaveBeenCalledWith('club-1', 't1', 'u-ref', { mode: 'SEEDED', seedCount: null });
  });

  it('PATCH /draw/weights — normalise les poids (nombre, null) et refuse un corps difforme', async () => {
    updateSeedWeights.mockResolvedValue(undefined);
    const ok = await request(app).patch(`${refBase}/draw/weights`).set(auth)
      .send({ weights: [{ regId: 'r1', seedWeight: 800 }, { regId: 'r2', seedWeight: null }] });
    expect(ok.status).toBe(200);
    expect(updateSeedWeights).toHaveBeenCalledWith('club-1', 't1',
      [{ regId: 'r1', seedWeight: 800 }, { regId: 'r2', seedWeight: null }], 'u-ref');
    const bad = await request(app).patch(`${refBase}/draw/weights`).set(auth).send({ weights: 'nope' });
    expect(bad.status).toBe(400);
  });

  it('POST /draw/swap — 400 si un slot est invalide', async () => {
    const res = await request(app).post(`${refBase}/draw/swap`).set(auth)
      .send({ a: { matchId: 'm1', slot: 3 }, b: { matchId: 'm2', slot: 1 } });
    expect(res.status).toBe(400);
    expect(swapSlots).not.toHaveBeenCalled();
  });

  it('POST /draw/start — 409 DRAW_STALE remonté tel quel', async () => {
    startDraw.mockRejectedValue(new Error('DRAW_STALE'));
    const res = await request(app).post(`${refBase}/draw/start`).set(auth);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('DRAW_STALE');
  });

  it('PUT /draw/matches/:matchId/score — délègue, 409 DOWNSTREAM_SCORED mappé', async () => {
    enterScore.mockResolvedValue(undefined);
    const ok = await request(app).put(`${refBase}/draw/matches/m1/score`).set(auth)
      .send({ sets: [[6, 3]], winner: 1 });
    expect(ok.status).toBe(200);
    expect(enterScore).toHaveBeenCalledWith('club-1', 't1', 'm1', { sets: [[6, 3]], winner: 1 }, 'u-ref');
    enterScore.mockRejectedValue(new Error('DOWNSTREAM_SCORED'));
    const ko = await request(app).put(`${refBase}/draw/matches/m1/score`).set(auth)
      .send({ sets: [[6, 3]], winner: 2 });
    expect(ko.status).toBe(409);
  });

  it('DELETE /draw/matches/:matchId/score?resetDownstream=1 — cascade transmise', async () => {
    clearScore.mockResolvedValue(undefined);
    const res = await request(app).delete(`${refBase}/draw/matches/m1/score?resetDownstream=1`).set(auth);
    expect(res.status).toBe(200);
    expect(clearScore).toHaveBeenCalledWith('club-1', 't1', 'm1', { resetDownstream: true }, 'u-ref');
  });

  it('DELETE /draw (abandon) et POST /draw/reset — délégation simple', async () => {
    discardDraw.mockResolvedValue(undefined);
    resetDraw.mockResolvedValue(undefined);
    expect((await request(app).delete(`${refBase}/draw`).set(auth)).status).toBe(200);
    expect(discardDraw).toHaveBeenCalledWith('club-1', 't1', 'u-ref');
    expect((await request(app).post(`${refBase}/draw/reset`).set(auth)).status).toBe(200);
    expect(resetDraw).toHaveBeenCalledWith('club-1', 't1', 'u-ref');
  });
});

describe('tableaux TMC — routes staff (admin.ts)', () => {
  beforeEach(() => {
    prismaMock.clubMember.findUnique.mockResolvedValue({ userId: 'u-ref', clubId: 'club-1', role: 'STAFF' } as any);
  });

  it('GET /draw — délègue au même cœur (clubId du membership)', async () => {
    getDraw.mockResolvedValue({ drawStatus: 'RUNNING' });
    const res = await request(app).get(`${staffBase}/draw`).set(auth);
    expect(res.status).toBe(200);
    expect(getDraw).toHaveBeenCalledWith('club-1', 't1');
  });

  it('GET /draw — sans token → 401', async () => {
    const res = await request(app).get(`${staffBase}/draw`);
    expect(res.status).toBe(401);
    expect(getDraw).not.toHaveBeenCalled();
  });

  it('PUT score — 409 MATCH_IS_BYE mappé côté staff aussi', async () => {
    enterScore.mockRejectedValue(new Error('MATCH_IS_BYE'));
    const res = await request(app).put(`${staffBase}/draw/matches/m1/score`).set(auth)
      .send({ sets: [[6, 0]], winner: 1 });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('MATCH_IS_BYE');
  });
});

describe('tableau public — GET /api/tournaments/:id/draw (tournaments.ts)', () => {
  it('200 sans auth quand le tableau est public', async () => {
    getPublicDraw.mockResolvedValue({ drawStatus: 'RUNNING', matches: [] });
    const res = await request(app).get('/api/tournaments/t1/draw');
    expect(res.status).toBe(200);
    expect(getPublicDraw).toHaveBeenCalledWith('t1');
  });

  it('404 DRAW_NOT_AVAILABLE pendant la composition', async () => {
    getPublicDraw.mockRejectedValue(new Error('DRAW_NOT_AVAILABLE'));
    const res = await request(app).get('/api/tournaments/t1/draw');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('DRAW_NOT_AVAILABLE');
  });
});

// --- Format de score, classements/poids, lancement de match (staff, admin.ts) ---
// Ce fichier mocke tout TournamentDrawService : pas de fixtures Prisma « club/tournoi/
// inscription/match déjà scoré » à monter — on simule chaque scénario via mock
// resolve/reject sur la méthode de service correspondante, comme le reste du fichier
// (cf. « PUT score — 409 MATCH_IS_BYE mappé côté staff aussi » ci-dessus).
describe('format de score', () => {
  beforeEach(() => {
    prismaMock.clubMember.findUnique.mockResolvedValue({ userId: 'u-ref', clubId: 'club-1', role: 'STAFF' } as any);
  });

  it('accepte un format connu en composition', async () => {
    setScoreFormat.mockResolvedValue(undefined);
    const res = await request(app).patch(`${staffBase}/draw/score-format`).set(auth)
      .send({ scoreFormat: 'D1' });
    expect(res.status).toBe(200);
    expect(setScoreFormat).toHaveBeenCalledWith('club-1', 't1', 'D1', 'u-ref');
  });

  it('refuse un format inconnu', async () => {
    setScoreFormat.mockRejectedValue(new Error('SCORE_FORMAT_INVALID'));
    const res = await request(app).patch(`${staffBase}/draw/score-format`).set(auth)
      .send({ scoreFormat: 'BEST_OF_5' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('SCORE_FORMAT_INVALID');
  });
});

describe('classements et poids', () => {
  beforeEach(() => {
    prismaMock.clubMember.findUnique.mockResolvedValue({ userId: 'u-ref', clubId: 'club-1', role: 'STAFF' } as any);
  });

  it('transmet les deux classements au service, puis relit le poids recalculé', async () => {
    updateSeedWeights.mockResolvedValue(undefined);
    const patch = await request(app).patch(`${staffBase}/draw/weights`).set(auth)
      .send({ weights: [{ regId: 'r1', captainRankPoints: 1450, partnerRankPoints: 1620 }] });
    expect(patch.status).toBe(200);
    expect(updateSeedWeights).toHaveBeenCalledWith('club-1', 't1',
      [{ regId: 'r1', captainRankPoints: 1450, partnerRankPoints: 1620 }], 'u-ref');

    // Le calcul de seedWeight (somme des 2 classements) vit dans le service, mocké ici —
    // on vérifie seulement que la route relit et transmet tel quel ce que renvoie getDraw.
    getDraw.mockResolvedValue({
      drawStatus: 'COMPOSING',
      registrations: [{ regId: 'r1', captainRankPoints: 1450, partnerRankPoints: 1620, seedWeight: 3070 }],
    });
    const get = await request(app).get(`${staffBase}/draw`).set(auth);
    const row = get.body.registrations.find((r: { regId: string }) => r.regId === 'r1');
    expect(row.captainRankPoints).toBe(1450);
    expect(row.partnerRankPoints).toBe(1620);
    expect(row.seedWeight).toBe(3070);
  });
});

describe('match en cours', () => {
  beforeEach(() => {
    prismaMock.clubMember.findUnique.mockResolvedValue({ userId: 'u-ref', clubId: 'club-1', role: 'STAFF' } as any);
  });

  it('lance un match avec un terrain', async () => {
    startMatch.mockResolvedValue(undefined);
    const res = await request(app).post(`${staffBase}/draw/matches/m1/start`).set(auth)
      .send({ courtLabel: 'Court 2' });
    expect(res.status).toBe(200);
    expect(startMatch).toHaveBeenCalledWith('club-1', 't1', 'm1', 'Court 2', 'u-ref');
  });

  it('refuse de lancer un match déjà scoré', async () => {
    startMatch.mockRejectedValue(new Error('MATCH_ALREADY_SCORED'));
    const res = await request(app).post(`${staffBase}/draw/matches/m1/start`).set(auth)
      .send({ courtLabel: 'Court 2' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('MATCH_ALREADY_SCORED');
  });

  it('annule le lancement d’un match', async () => {
    unstartMatch.mockResolvedValue(undefined);
    const res = await request(app).delete(`${staffBase}/draw/matches/m1/start`).set(auth);
    expect(res.status).toBe(200);
    expect(unstartMatch).toHaveBeenCalledWith('club-1', 't1', 'm1', 'u-ref');
  });
});

// --- Mêmes 3 routes côté J/A (clubs.ts) : mêmes 2 gates que le reste du fichier. ---
describe('tableaux TMC — nouvelles routes J/A (clubs.ts)', () => {
  it('PATCH /draw/score-format — 403 NOT_A_REFEREE sans la facette, service jamais appelé', async () => {
    resolveReferee.mockResolvedValue(false);
    const res = await request(app).patch(`${refBase}/draw/score-format`).set(auth)
      .send({ scoreFormat: 'D1' });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('NOT_A_REFEREE');
    expect(setScoreFormat).not.toHaveBeenCalled();
  });

  it('PATCH /draw/score-format — délègue au cœur (clubId, tournamentId)', async () => {
    setScoreFormat.mockResolvedValue(undefined);
    const res = await request(app).patch(`${refBase}/draw/score-format`).set(auth)
      .send({ scoreFormat: 'D1' });
    expect(res.status).toBe(200);
    expect(setScoreFormat).toHaveBeenCalledWith('club-1', 't1', 'D1', 'u-ref');
  });

  it('POST /draw/matches/:matchId/start — 403 TOURNAMENT_NOT_YOURS pour le tournoi d’un autre J/A', async () => {
    assertRefereeOwnsTournament.mockRejectedValue(new Error('TOURNAMENT_NOT_YOURS'));
    const res = await request(app).post(`${refBase}/draw/matches/m1/start`).set(auth).send({});
    expect(res.status).toBe(403);
    expect(startMatch).not.toHaveBeenCalled();
  });

  it('POST /draw/matches/:matchId/start — délègue (terrain optionnel)', async () => {
    startMatch.mockResolvedValue(undefined);
    const res = await request(app).post(`${refBase}/draw/matches/m1/start`).set(auth).send({});
    expect(res.status).toBe(200);
    expect(startMatch).toHaveBeenCalledWith('club-1', 't1', 'm1', null, 'u-ref');
  });

  it('DELETE /draw/matches/:matchId/start — délègue', async () => {
    unstartMatch.mockResolvedValue(undefined);
    const res = await request(app).delete(`${refBase}/draw/matches/m1/start`).set(auth);
    expect(res.status).toBe(200);
    expect(unstartMatch).toHaveBeenCalledWith('club-1', 't1', 'm1', 'u-ref');
  });
});
