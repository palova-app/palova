import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';

// --- Scaffold : mocks des services à effets de bord au chargement de clubs.ts ---
// (copiés VERBATIM depuis clubs.coach.routes.test.ts)
jest.mock('../../services/match/openMatch.service', () => ({
  OpenMatchService: jest.fn().mockImplementation(() => ({
    listOpenMatches:       jest.fn().mockResolvedValue([]),
    getOpenMatch:          jest.fn().mockResolvedValue({ id: 'match-1' }),
    joinOpenMatch:         jest.fn().mockResolvedValue({}),
    leaveOpenMatch:        jest.fn().mockResolvedValue({}),
    removeOpenMatchPlayer: jest.fn().mockResolvedValue({}),
    addOpenMatchPlayer:    jest.fn().mockResolvedValue({}),
    setTeams:              jest.fn().mockResolvedValue({ id: 'match-1' }),
  })),
}));

jest.mock('../../services/chat/openMatchChat.service', () => ({
  OpenMatchChatService: jest.fn().mockImplementation(() => ({
    assertChatAccessPublic: jest.fn().mockResolvedValue(undefined),
    listMessages:           jest.fn().mockResolvedValue([]),
    postMessage:            jest.fn().mockResolvedValue({}),
    deleteMessage:          jest.fn().mockResolvedValue({}),
    markRead:               jest.fn().mockResolvedValue({ count: 0 }),
    unreadCount:            jest.fn().mockResolvedValue({ count: 0 }),
  })),
}));

jest.mock('../../services/chat/moderation.service', () => ({
  ModerationService: jest.fn().mockImplementation(() => ({
    reportOpenMatchMessage: jest.fn().mockResolvedValue({ id: 'rep-1' }),
  })),
}));

// --- Mock ciblé : TournamentService (classe instanciée au chargement de clubs.ts) ---
const resolveReferee = jest.fn(), listRefereeTournaments = jest.fn(), refereeListRegistrations = jest.fn(),
  refereePromoteRegistration = jest.fn(), refereeRemoveRegistration = jest.fn(),
  getRefereeContactPolicy = jest.fn(), setRefereeContact = jest.fn();
// Table de marque — cœur partagé, appelé par les nouvelles routes J/A de cette Task 8.
// assertRefereeOwnsTournament (étage 2) est posée à la porte J/A depuis le fix de la faille
// d'autorisation : sans elle, n'importe quel J/A actif du club pouvait agir sur la table de
// marque de n'importe quel tournoi du club, pas seulement le sien.
const listMarkTable = jest.fn(), listMarkTableLog = jest.fn(), setPresence = jest.fn(),
  markTablePromote = jest.fn(), markTableRemove = jest.fn(), declareForfeit = jest.fn(),
  replacePlayer = jest.fn(), addToBench = jest.fn(), removeFromBench = jest.fn(),
  pairFromBench = jest.fn(), addLateRegistration = jest.fn(), assertRefereeOwnsTournament = jest.fn(),
  assertContactableParticipant = jest.fn(), importRegistrations = jest.fn();
jest.mock('../../services/tournament/tournament.service', () => ({
  TournamentService: jest.fn().mockImplementation(() => ({
    resolveReferee, listRefereeTournaments, refereeListRegistrations,
    refereePromoteRegistration, refereeRemoveRegistration,
    getRefereeContactPolicy, setRefereeContact,
    listMarkTable, listMarkTableLog, setPresence, markTablePromote, markTableRemove,
    declareForfeit, replacePlayer, addToBench, removeFromBench, pairFromBench, addLateRegistration,
    assertRefereeOwnsTournament, assertContactableParticipant, importRegistrations,
    listPublicByClubSlug: jest.fn().mockResolvedValue([]),
  })),
}));

// --- Mock ciblé : MessagingService — la route mark-table/contact délègue INTÉGRALEMENT à la
// messagerie (bypassOptOut), gardes DM testées chez elle (cf. tournaments.routes.test.ts).
const getOrCreateConversation = jest.fn();
jest.mock('../../services/chat/messaging.service', () => ({
  MessagingService: jest.fn().mockImplementation(() => ({ getOrCreateConversation })),
}));

// --- Mock ciblé : lessonService (l'autre facette lue par /me/facets) ---
const resolveCoach = jest.fn();
jest.mock('../../services/lesson/lesson.service', () => ({
  lessonService: { resolveCoach, listPublicByClubSlug: jest.fn().mockResolvedValue([]) },
}));

// --- Mock ciblé : EventService — depuis l'ouverture du réglage de disponibilité aux deux
// facettes, la porte de /contact-policy interroge AUSSI resolveOrganizer, et /me/facets
// remonte la facette organisateur. ---
const resolveOrganizer = jest.fn();
jest.mock('../../services/event/event.service', () => ({
  EventService: jest.fn().mockImplementation(() => ({
    resolveOrganizer,
    listPublicByClubSlug: jest.fn().mockResolvedValue([]),
  })),
}));

// --- Mock ciblé : ensureActiveMembership (résout le club + adhésion) ---
jest.mock('../../services/club/membership', () => ({
  ensureActiveMembership: jest.fn().mockResolvedValue({ id: 'club-1' }),
}));

import app from '../../app';

const SECRET = process.env.JWT_SECRET!;
if (!SECRET) throw new Error('JWT_SECRET manquant');
const token = jwt.sign({ id: 'u-ref', email: 'r@x.fr' }, SECRET, { expiresIn: '1h' });
const auth = { Authorization: `Bearer ${token}` };
const base = '/api/clubs/demo/me/referee';

// Défaut « pas organisateur » : les tests J/A existants décrivent un pur juge-arbitre, et
// laisser resolveOrganizer non résolu ferait échouer le Promise.all de la porte.
beforeEach(() => { jest.clearAllMocks(); resolveOrganizer.mockResolvedValue(false); });

describe('GET /me/facets', () => {
  it('reflète les TROIS facettes (coach + J/A + organisateur) en un seul aller-retour', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'ACTIVE' } as any);
    resolveCoach.mockResolvedValue({ id: 'coach-1' });
    resolveReferee.mockResolvedValue(true);
    resolveOrganizer.mockResolvedValue(true);
    const res = await request(app).get('/api/clubs/demo/me/facets').set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ isCoach: true, isReferee: true, isOrganizer: true });
  });

  it('renvoie les trois facettes à false pour un membre lambda', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'ACTIVE' } as any);
    resolveCoach.mockResolvedValue(null);
    resolveReferee.mockResolvedValue(false);
    const res = await request(app).get('/api/clubs/demo/me/facets').set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ isCoach: false, isReferee: false, isOrganizer: false });
  });

  // L'entrée de menu « Organisation » se décide là-dessus : sans cette facette dans la
  // réponse, un organisateur pur n'aurait aucun chemin vers son réglage de disponibilité.
  it('distingue les facettes : organisateur sans être J/A ni coach', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'ACTIVE' } as any);
    resolveCoach.mockResolvedValue(null);
    resolveReferee.mockResolvedValue(false);
    resolveOrganizer.mockResolvedValue(true);
    const res = await request(app).get('/api/clubs/demo/me/facets').set(auth);
    expect(res.body).toEqual({ isCoach: false, isReferee: false, isOrganizer: true });
  });

  it('distingue les facettes : J/A sans être coach', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'ACTIVE' } as any);
    resolveCoach.mockResolvedValue(null);
    resolveReferee.mockResolvedValue(true);
    const res = await request(app).get('/api/clubs/demo/me/facets').set(auth);
    expect(res.body).toEqual({ isCoach: false, isReferee: true, isOrganizer: false });
  });

  // Le menu ne doit jamais bruiter : un club inconnu/inactif rend un signal négatif, pas une erreur.
  it('club inconnu → 200, toutes facettes à false (jamais 404/403)', async () => {
    prismaMock.club.findUnique.mockResolvedValue(null as any);
    const res = await request(app).get('/api/clubs/nope/me/facets').set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ isCoach: false, isReferee: false, isOrganizer: false });
  });

  it('club inactif → 200, toutes facettes à false (jamais 404/403)', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'SUSPENDED' } as any);
    const res = await request(app).get('/api/clubs/demo/me/facets').set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ isCoach: false, isReferee: false, isOrganizer: false });
    expect(resolveReferee).not.toHaveBeenCalled();
    expect(resolveOrganizer).not.toHaveBeenCalled();
  });

  it('sans token → 401', async () => {
    const res = await request(app).get('/api/clubs/demo/me/facets');
    expect(res.status).toBe(401);
  });
});

describe('Routes espace juge-arbitre', () => {
  // LE test du gate : sans la facette, un membre lambda ne lit RIEN de l'espace J/A.
  // Si la ligne resolveReferee saute d'une route, ce test doit virer au rouge.
  it('GET /me/referee/tournaments → 403 NOT_A_REFEREE sans la facette', async () => {
    resolveReferee.mockResolvedValue(false);
    const res = await request(app).get(`${base}/tournaments`).set(auth);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('NOT_A_REFEREE');
    expect(listRefereeTournaments).not.toHaveBeenCalled();
  });

  it('GET /me/referee/tournaments → 200 + liste, scope upcoming par défaut', async () => {
    resolveReferee.mockResolvedValue(true);
    listRefereeTournaments.mockResolvedValue([{ id: 'trn-1' }]);
    const res = await request(app).get(`${base}/tournaments`).set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ id: 'trn-1' }]);
    expect(listRefereeTournaments).toHaveBeenCalledWith('club-1', 'u-ref', 'upcoming');
  });

  it('GET /me/referee/tournaments?scope=past → délègue avec past', async () => {
    resolveReferee.mockResolvedValue(true);
    listRefereeTournaments.mockResolvedValue([]);
    const res = await request(app).get(`${base}/tournaments?scope=past`).set(auth);
    expect(res.status).toBe(200);
    expect(listRefereeTournaments).toHaveBeenCalledWith('club-1', 'u-ref', 'past');
  });

  it('GET registrations → 403 NOT_A_REFEREE sans la facette', async () => {
    resolveReferee.mockResolvedValue(false);
    const res = await request(app).get(`${base}/tournaments/trn-1/registrations`).set(auth);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('NOT_A_REFEREE');
    expect(refereeListRegistrations).not.toHaveBeenCalled();
  });

  it('GET registrations → 200 + roster (délègue refereeListRegistrations)', async () => {
    resolveReferee.mockResolvedValue(true);
    refereeListRegistrations.mockResolvedValue([{ id: 'reg-1' }]);
    const res = await request(app).get(`${base}/tournaments/trn-1/registrations`).set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ id: 'reg-1' }]);
    expect(refereeListRegistrations).toHaveBeenCalledWith('club-1', 'u-ref', 'trn-1');
  });

  it('GET registrations → 404 TOURNAMENT_NOT_FOUND remonté', async () => {
    resolveReferee.mockResolvedValue(true);
    refereeListRegistrations.mockRejectedValue(new Error('TOURNAMENT_NOT_FOUND'));
    const res = await request(app).get(`${base}/tournaments/trn-x/registrations`).set(auth);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('TOURNAMENT_NOT_FOUND');
  });

  it('POST promote → 200 (délègue refereePromoteRegistration)', async () => {
    resolveReferee.mockResolvedValue(true);
    refereePromoteRegistration.mockResolvedValue({ id: 'reg-1', status: 'CONFIRMED' });
    const res = await request(app).post(`${base}/tournaments/trn-1/registrations/reg-1/promote`).set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: 'reg-1', status: 'CONFIRMED' });
    expect(refereePromoteRegistration).toHaveBeenCalledWith('club-1', 'u-ref', 'trn-1', 'reg-1');
  });

  it('POST promote → 403 NOT_A_REFEREE sans la facette', async () => {
    resolveReferee.mockResolvedValue(false);
    const res = await request(app).post(`${base}/tournaments/trn-1/registrations/reg-1/promote`).set(auth);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('NOT_A_REFEREE');
    expect(refereePromoteRegistration).not.toHaveBeenCalled();
  });

  it('DELETE registration → 200 (délègue refereeRemoveRegistration)', async () => {
    resolveReferee.mockResolvedValue(true);
    refereeRemoveRegistration.mockResolvedValue({ cancelled: true, promotedRegistrationId: null });
    const res = await request(app).delete(`${base}/tournaments/trn-1/registrations/reg-1`).set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ cancelled: true, promotedRegistrationId: null });
    expect(refereeRemoveRegistration).toHaveBeenCalledWith('club-1', 'u-ref', 'trn-1', 'reg-1');
  });

  // La facette ne suffit pas : le tournoi d'un AUTRE J/A reste fermé (gate = propriété).
  it('DELETE registration → 403 TOURNAMENT_NOT_YOURS remonté', async () => {
    resolveReferee.mockResolvedValue(true);
    refereeRemoveRegistration.mockRejectedValue(new Error('TOURNAMENT_NOT_YOURS'));
    const res = await request(app).delete(`${base}/tournaments/trn-9/registrations/reg-1`).set(auth);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('TOURNAMENT_NOT_YOURS');
  });

  it('DELETE registration → 403 NOT_A_REFEREE sans la facette', async () => {
    resolveReferee.mockResolvedValue(false);
    const res = await request(app).delete(`${base}/tournaments/trn-1/registrations/reg-1`).set(auth);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('NOT_A_REFEREE');
    expect(refereeRemoveRegistration).not.toHaveBeenCalled();
  });

  it('sans token → 401', async () => {
    const res = await request(app).get(`${base}/tournaments`);
    expect(res.status).toBe(401);
  });
});

describe('table de marque — routes J/A', () => {
  beforeEach(() => {
    resolveReferee.mockResolvedValue(true);
    assertRefereeOwnsTournament.mockResolvedValue(undefined);
  });

  // LE test du gate : sans la facette, un J/A lambda ne lit RIEN de la table de marque.
  // Mutation-vérifié (cf. rapport) : retirer le `if (!resolveReferee...)` d'une route fait virer ce test au rouge.
  it('GET mark-table — 403 NOT_A_REFEREE sans la facette', async () => {
    resolveReferee.mockResolvedValue(false);
    const res = await request(app).get(`${base}/tournaments/t1/mark-table`).set(auth);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('NOT_A_REFEREE');
    expect(listMarkTable).not.toHaveBeenCalled();
  });

  it('GET mark-table — 200 avec la facette', async () => {
    listMarkTable.mockResolvedValue({ registrations: [] });
    const res = await request(app).get(`${base}/tournaments/t1/mark-table`).set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ registrations: [] });
    expect(listMarkTable).toHaveBeenCalledWith('club-1', 't1');
    expect(assertRefereeOwnsTournament).toHaveBeenCalledWith('t1', 'club-1', 'u-ref');
  });

  // Faille corrigée : la facette seule ne suffit pas — un J/A actif du club ne doit pas
  // pouvoir agir sur la table de marque d'un tournoi qui n'est pas le sien (étage 2, TOURNAMENT_NOT_YOURS).
  it('GET mark-table — 403 TOURNAMENT_NOT_YOURS si le tournoi n\'est pas le sien', async () => {
    assertRefereeOwnsTournament.mockRejectedValue(new Error('TOURNAMENT_NOT_YOURS'));
    const res = await request(app).get(`${base}/tournaments/t9/mark-table`).set(auth);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('TOURNAMENT_NOT_YOURS');
    expect(listMarkTable).not.toHaveBeenCalled();
  });

  it('POST forfeit — 403 TOURNAMENT_NOT_YOURS si le tournoi n\'est pas le sien', async () => {
    assertRefereeOwnsTournament.mockRejectedValue(new Error('TOURNAMENT_NOT_YOURS'));
    const res = await request(app)
      .post(`${base}/tournaments/t9/registrations/r1/forfeit`)
      .set(auth).send({ side: 'PARTNER' });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('TOURNAMENT_NOT_YOURS');
    expect(declareForfeit).not.toHaveBeenCalled();
  });

  it('POST mark-table/registrations/:regId/promote — 403 TOURNAMENT_NOT_YOURS si le tournoi n\'est pas le sien', async () => {
    assertRefereeOwnsTournament.mockRejectedValue(new Error('TOURNAMENT_NOT_YOURS'));
    const res = await request(app).post(`${base}/tournaments/t9/mark-table/registrations/r1/promote`).set(auth);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('TOURNAMENT_NOT_YOURS');
    expect(markTablePromote).not.toHaveBeenCalled();
  });

  it('GET mark-table/log — 200, délègue listMarkTableLog', async () => {
    listMarkTableLog.mockResolvedValue([{ id: 'log-1' }]);
    const res = await request(app).get(`${base}/tournaments/t1/mark-table/log`).set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ id: 'log-1' }]);
    expect(listMarkTableLog).toHaveBeenCalledWith('club-1', 't1');
  });

  it('GET mark-table/log — 403 NOT_A_REFEREE sans la facette', async () => {
    resolveReferee.mockResolvedValue(false);
    const res = await request(app).get(`${base}/tournaments/t1/mark-table/log`).set(auth);
    expect(res.status).toBe(403);
    expect(listMarkTableLog).not.toHaveBeenCalled();
  });

  it('POST presence — délègue avec side+presence', async () => {
    setPresence.mockResolvedValue(undefined);
    const res = await request(app)
      .post(`${base}/tournaments/t1/registrations/r1/presence`)
      .set(auth).send({ side: 'CAPTAIN', presence: 'PRESENT' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(setPresence).toHaveBeenCalledWith('club-1', 't1', 'r1', 'CAPTAIN', 'PRESENT', 'u-ref');
  });

  it('POST presence — 400 VALIDATION_ERROR si side/presence invalides', async () => {
    const res = await request(app)
      .post(`${base}/tournaments/t1/registrations/r1/presence`)
      .set(auth).send({ side: 'REFEREE', presence: 'PRESENT' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(setPresence).not.toHaveBeenCalled();
  });

  it('POST forfeit — délègue avec side, remonte le résultat', async () => {
    declareForfeit.mockResolvedValue({ id: 'r1', status: 'CANCELLED' });
    const res = await request(app)
      .post(`${base}/tournaments/t1/registrations/r1/forfeit`)
      .set(auth).send({ side: 'PARTNER' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: 'r1', status: 'CANCELLED' });
    expect(declareForfeit).toHaveBeenCalledWith('club-1', 't1', 'r1', 'PARTNER', 'u-ref');
  });

  it('POST forfeit — 400 VALIDATION_ERROR si side invalide', async () => {
    const res = await request(app)
      .post(`${base}/tournaments/t1/registrations/r1/forfeit`)
      .set(auth).send({ side: 'NOBODY' });
    expect(res.status).toBe(400);
    expect(declareForfeit).not.toHaveBeenCalled();
  });

  it('POST replace — délègue side+newUserId', async () => {
    replacePlayer.mockResolvedValue(undefined);
    const res = await request(app)
      .post(`${base}/tournaments/t1/registrations/r1/replace`)
      .set(auth).send({ side: 'CAPTAIN', newUserId: 'u9' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(replacePlayer).toHaveBeenCalledWith('club-1', 't1', 'r1', 'CAPTAIN', 'u9', 'u-ref', { releaseWaitlistedRegId: null });
  });

  it('POST replace — GENDER_MISMATCH remonte 400', async () => {
    replacePlayer.mockRejectedValue(new Error('GENDER_MISMATCH'));
    const res = await request(app)
      .post(`${base}/tournaments/t1/registrations/r1/replace`)
      .set(auth).send({ side: 'CAPTAIN', newUserId: 'u9' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('GENDER_MISMATCH');
  });

  it('POST replace — 400 VALIDATION_ERROR si newUserId manquant', async () => {
    const res = await request(app)
      .post(`${base}/tournaments/t1/registrations/r1/replace`)
      .set(auth).send({ side: 'CAPTAIN' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(replacePlayer).not.toHaveBeenCalled();
  });

  it('POST mark-table/contact : garde J/A, puis délègue à la messagerie avec bypassOptOut', async () => {
    assertContactableParticipant.mockResolvedValue('padel-arena-paris');
    getOrCreateConversation.mockResolvedValue({ id: 'conv-1' });
    const res = await request(app)
      .post(`${base}/tournaments/t1/mark-table/contact`)
      .set(auth).send({ userId: 'u2' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: 'conv-1' });
    expect(assertContactableParticipant).toHaveBeenCalledWith('club-1', 't1', 'u2');
    expect(getOrCreateConversation).toHaveBeenCalledWith('u-ref', 'u2', 'padel-arena-paris', { bypassOptOut: true });
  });

  it('POST mark-table/contact : 400 sans userId', async () => {
    const res = await request(app)
      .post(`${base}/tournaments/t1/mark-table/contact`)
      .set(auth).send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(assertContactableParticipant).not.toHaveBeenCalled();
    expect(getOrCreateConversation).not.toHaveBeenCalled();
  });

  it('POST mark-table/contact : 403 TOURNAMENT_NOT_YOURS si le tournoi n\'est pas le sien', async () => {
    assertRefereeOwnsTournament.mockRejectedValue(new Error('TOURNAMENT_NOT_YOURS'));
    const res = await request(app)
      .post(`${base}/tournaments/t9/mark-table/contact`)
      .set(auth).send({ userId: 'u2' });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('TOURNAMENT_NOT_YOURS');
    expect(assertContactableParticipant).not.toHaveBeenCalled();
  });

  it('POST mark-table/contact : 404 REGISTRATION_NOT_FOUND remonté depuis assertContactableParticipant', async () => {
    assertContactableParticipant.mockRejectedValue(new Error('REGISTRATION_NOT_FOUND'));
    const res = await request(app)
      .post(`${base}/tournaments/t1/mark-table/contact`)
      .set(auth).send({ userId: 'u2' });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('REGISTRATION_NOT_FOUND');
    expect(getOrCreateConversation).not.toHaveBeenCalled();
  });

  it('POST bench — 201, délègue userId', async () => {
    addToBench.mockResolvedValue(undefined);
    const res = await request(app)
      .post(`${base}/tournaments/t1/bench`)
      .set(auth).send({ userId: 'u9' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ ok: true });
    expect(addToBench).toHaveBeenCalledWith('club-1', 't1', 'u9', 'u-ref');
  });

  it('POST bench — 400 VALIDATION_ERROR si userId manquant', async () => {
    const res = await request(app).post(`${base}/tournaments/t1/bench`).set(auth).send({});
    expect(res.status).toBe(400);
    expect(addToBench).not.toHaveBeenCalled();
  });

  it('POST bench — 409 ALREADY_ON_BENCH remonté', async () => {
    addToBench.mockRejectedValue(new Error('ALREADY_ON_BENCH'));
    const res = await request(app).post(`${base}/tournaments/t1/bench`).set(auth).send({ userId: 'u9' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('ALREADY_ON_BENCH');
  });

  it('DELETE bench/:userId — 200', async () => {
    removeFromBench.mockResolvedValue(undefined);
    const res = await request(app).delete(`${base}/tournaments/t1/bench/u9`).set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(removeFromBench).toHaveBeenCalledWith('club-1', 't1', 'u9', 'u-ref');
  });

  it('DELETE bench/:userId — 404 BENCH_ENTRY_NOT_FOUND remonté', async () => {
    removeFromBench.mockRejectedValue(new Error('BENCH_ENTRY_NOT_FOUND'));
    const res = await request(app).delete(`${base}/tournaments/t1/bench/u9`).set(auth);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('BENCH_ENTRY_NOT_FOUND');
  });

  it('DELETE bench/:userId — 403 NOT_A_REFEREE sans la facette', async () => {
    resolveReferee.mockResolvedValue(false);
    const res = await request(app).delete(`${base}/tournaments/t1/bench/u9`).set(auth);
    expect(res.status).toBe(403);
    expect(removeFromBench).not.toHaveBeenCalled();
  });

  it('POST bench/pair — 201, délègue userAId+userBId', async () => {
    pairFromBench.mockResolvedValue({ id: 'reg-new' });
    const res = await request(app)
      .post(`${base}/tournaments/t1/bench/pair`)
      .set(auth).send({ userAId: 'ua', userBId: 'ub' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: 'reg-new' });
    expect(pairFromBench).toHaveBeenCalledWith('club-1', 't1', 'ua', 'ub', 'u-ref');
  });

  it('POST bench/pair — 400 VALIDATION_ERROR si un id manque', async () => {
    const res = await request(app).post(`${base}/tournaments/t1/bench/pair`).set(auth).send({ userAId: 'ua' });
    expect(res.status).toBe(400);
    expect(pairFromBench).not.toHaveBeenCalled();
  });

  it('POST registrations (binôme tardif) — 201, délègue captainUserId+partnerUserId', async () => {
    addLateRegistration.mockResolvedValue({ id: 'reg-late' });
    const res = await request(app)
      .post(`${base}/tournaments/t1/registrations`)
      .set(auth).send({ captainUserId: 'ua', partnerUserId: 'ub' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: 'reg-late' });
    expect(addLateRegistration).toHaveBeenCalledWith('club-1', 't1', 'ua', 'ub', 'u-ref');
  });

  it('POST registrations (binôme tardif) — 400 VALIDATION_ERROR si partenaire manquant', async () => {
    const res = await request(app).post(`${base}/tournaments/t1/registrations`).set(auth).send({ captainUserId: 'ua' });
    expect(res.status).toBe(400);
    expect(addLateRegistration).not.toHaveBeenCalled();
  });

  it('POST mark-table/registrations/:regId/promote — 200, délègue markTablePromote', async () => {
    markTablePromote.mockResolvedValue({ id: 'r1', status: 'CONFIRMED' });
    const res = await request(app).post(`${base}/tournaments/t1/mark-table/registrations/r1/promote`).set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: 'r1', status: 'CONFIRMED' });
    expect(markTablePromote).toHaveBeenCalledWith('club-1', 't1', 'r1', 'u-ref');
  });

  it('POST mark-table/registrations/:regId/promote — 403 NOT_A_REFEREE sans la facette', async () => {
    resolveReferee.mockResolvedValue(false);
    const res = await request(app).post(`${base}/tournaments/t1/mark-table/registrations/r1/promote`).set(auth);
    expect(res.status).toBe(403);
    expect(markTablePromote).not.toHaveBeenCalled();
  });

  it('DELETE mark-table/registrations/:regId — 200, délègue markTableRemove', async () => {
    markTableRemove.mockResolvedValue({ cancelled: true });
    const res = await request(app).delete(`${base}/tournaments/t1/mark-table/registrations/r1`).set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ cancelled: true });
    expect(markTableRemove).toHaveBeenCalledWith('club-1', 't1', 'r1', 'u-ref');
  });

  it('DELETE mark-table/registrations/:regId — 403 NOT_A_REFEREE sans la facette', async () => {
    resolveReferee.mockResolvedValue(false);
    const res = await request(app).delete(`${base}/tournaments/t1/mark-table/registrations/r1`).set(auth);
    expect(res.status).toBe(403);
    expect(markTableRemove).not.toHaveBeenCalled();
  });

  it('sans token → 401 (mark-table)', async () => {
    const res = await request(app).get(`${base}/tournaments/t1/mark-table`);
    expect(res.status).toBe(401);
  });
});

// Réglage de contactabilité : famille /me/referee/*, gate resolveReferee (étage 1 seul —
// pas de tournoi en jeu, donc pas d'étage 2).
describe('GET/PATCH /me/referee/contact-policy', () => {
  it('GET renvoie le réglage du J/A', async () => {
    resolveReferee.mockResolvedValue(true);
    getRefereeContactPolicy.mockResolvedValue({ policy: 'AFTER_DEADLINE' });
    const res = await request(app).get(`${base}/contact-policy`).set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ policy: 'AFTER_DEADLINE' });
    expect(getRefereeContactPolicy).toHaveBeenCalledWith('club-1', 'u-ref');
  });

  it('GET sans AUCUNE des deux facettes → 403 NOT_A_HOST', async () => {
    resolveReferee.mockResolvedValue(false);
    resolveOrganizer.mockResolvedValue(false);
    const res = await request(app).get(`${base}/contact-policy`).set(auth);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('NOT_A_HOST');
    expect(getRefereeContactPolicy).not.toHaveBeenCalled();
  });

  // Le cœur de l'ouverture aux deux facettes : un organisateur d'events qui n'arbitre aucun
  // tournoi doit pouvoir lire ET écrire son réglage. Sans ça il reste cloué à AFTER_DEADLINE,
  // donc joignable seulement quelques heures avant son event.
  it('GET pour un organisateur qui n\'est PAS juge-arbitre → 200', async () => {
    resolveReferee.mockResolvedValue(false);
    resolveOrganizer.mockResolvedValue(true);
    getRefereeContactPolicy.mockResolvedValue({ policy: 'AFTER_DEADLINE' });
    const res = await request(app).get(`${base}/contact-policy`).set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ policy: 'AFTER_DEADLINE' });
  });

  it('PATCH pour un organisateur qui n\'est PAS juge-arbitre → 200', async () => {
    resolveReferee.mockResolvedValue(false);
    resolveOrganizer.mockResolvedValue(true);
    setRefereeContact.mockResolvedValue({ policy: 'ALWAYS', channel: 'MESSAGING', value: null });
    const res = await request(app).patch(`${base}/contact-policy`).set(auth).send({ policy: 'ALWAYS' });
    expect(res.status).toBe(200);
    expect(setRefereeContact).toHaveBeenCalledWith('club-1', 'u-ref', { policy: 'ALWAYS' });
  });

  it('PATCH relaie la nouvelle valeur', async () => {
    resolveReferee.mockResolvedValue(true);
    setRefereeContact.mockResolvedValue({ policy: 'NEVER', channel: 'MESSAGING', value: null });
    const res = await request(app).patch(`${base}/contact-policy`).set(auth).send({ policy: 'NEVER' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ policy: 'NEVER', channel: 'MESSAGING', value: null });
    expect(setRefereeContact).toHaveBeenCalledWith('club-1', 'u-ref', { policy: 'NEVER' });
  });

  it('PATCH sans facette → 403, service jamais appelé', async () => {
    resolveReferee.mockResolvedValue(false);
    const res = await request(app).patch(`${base}/contact-policy`).set(auth).send({ policy: 'NEVER' });
    expect(res.status).toBe(403);
    expect(setRefereeContact).not.toHaveBeenCalled();
  });

  it('PATCH valeur invalide → 400 (VALIDATION_ERROR du service)', async () => {
    resolveReferee.mockResolvedValue(true);
    setRefereeContact.mockRejectedValue(new Error('VALIDATION_ERROR'));
    const res = await request(app).patch(`${base}/contact-policy`).set(auth).send({ policy: 'XX' });
    expect(res.status).toBe(400);
  });
});

// Second axe du réglage : PAR QUOI l'hôte accepte d'être joint — plusieurs canaux à la fois.
// La validation vit dans le service (module pur) ; ici on garde le CÂBLAGE : ce que la route
// transmet, et rien de plus.
describe('PATCH /me/referee/contact-policy — canaux', () => {
  const settings = (over = {}) => ({ policy: 'ALWAYS', messaging: true, phone: null, email: null, ...over });

  it('transmet la fenêtre et les trois canaux au service', async () => {
    resolveReferee.mockResolvedValue(true);
    setRefereeContact.mockResolvedValue(settings({ phone: '06 12 34 56 78', email: 'ja@palova.fr' }));

    const res = await request(app).patch(`${base}/contact-policy`).set(auth)
      .send({ policy: 'ALWAYS', messaging: true, phone: '06 12 34 56 78', email: 'ja@palova.fr' });

    expect(res.status).toBe(200);
    expect(setRefereeContact).toHaveBeenCalledWith('club-1', 'u-ref', {
      policy: 'ALWAYS', messaging: true, phone: '06 12 34 56 78', email: 'ja@palova.fr',
    });
  });

  // Un patch partiel ne doit pas se transformer en écriture de tous les champs à undefined.
  it('ne transmet que les champs réellement envoyés', async () => {
    resolveReferee.mockResolvedValue(true);
    setRefereeContact.mockResolvedValue(settings({ email: 'ja@palova.fr' }));

    await request(app).patch(`${base}/contact-policy`).set(auth).send({ email: 'ja@palova.fr' });

    expect(setRefereeContact).toHaveBeenCalledWith('club-1', 'u-ref', { email: 'ja@palova.fr' });
  });

  // Décocher un canal = vider sa coordonnée. La chaîne vide doit donc traverser la route :
  // la traiter comme « absente » rendrait le décochage impossible.
  it('transmet une coordonnée vidée (décochage), sans la confondre avec un champ absent', async () => {
    resolveReferee.mockResolvedValue(true);
    setRefereeContact.mockResolvedValue(settings());

    await request(app).patch(`${base}/contact-policy`).set(auth).send({ phone: '' });

    expect(setRefereeContact).toHaveBeenCalledWith('club-1', 'u-ref', { phone: '' });
  });

  // Le service est mocké ici : ce test garde le MAPPING d'erreur, pas la validation
  // (elle est couverte pour de vrai côté service et côté module pur).
  it('VALIDATION_ERROR du service est mappé en 400', async () => {
    resolveReferee.mockResolvedValue(true);
    setRefereeContact.mockRejectedValue(new Error('VALIDATION_ERROR'));
    const res = await request(app).patch(`${base}/contact-policy`).set(auth).send({ phone: 'appelez-moi' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
  });
});

describe('POST /me/referee/tournaments/:id/registrations/import', () => {
  it('importe et rend le compte rendu du service', async () => {
    resolveReferee.mockResolvedValue(true);
    assertRefereeOwnsTournament.mockResolvedValue(undefined);
    importRegistrations.mockResolvedValue({ created: 2, total: 3, unverified: [], rejected: [{ line: 4, pair: 'X', reason: 'Ligne incomplète.' }] });
    const rows = [{ captain: { firstName: 'Ada' }, partner: { firstName: 'Ines' } }];
    const res = await request(app).post(`${base}/tournaments/t1/registrations/import`).set(auth).send({ rows });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ created: 2, total: 3 });
    expect(importRegistrations).toHaveBeenCalledWith('club-1', 't1', rows);
  });

  it('refuse un membre qui n’est pas juge-arbitre', async () => {
    resolveReferee.mockResolvedValue(false);
    const res = await request(app).post(`${base}/tournaments/t1/registrations/import`).set(auth).send({ rows: [] });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('NOT_A_REFEREE');
    expect(importRegistrations).not.toHaveBeenCalled();
  });

  it('refuse le tournoi d’un CONFRÈRE — la garde de propriété passe AVANT l’écriture', async () => {
    // ⚠️ Sans elle, n'importe quel J/A actif du club remplirait le tableau d'un autre.
    resolveReferee.mockResolvedValue(true);
    assertRefereeOwnsTournament.mockRejectedValue(new Error('TOURNAMENT_NOT_YOURS'));
    const res = await request(app).post(`${base}/tournaments/t1/registrations/import`).set(auth).send({ rows: [] });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('TOURNAMENT_NOT_YOURS');
    expect(importRegistrations).not.toHaveBeenCalled();
  });

  it('un fichier trop gros est NOMMÉ (413), jamais « erreur interne »', async () => {
    // ⚠️ Un code absent d'`ERROR_STATUS` tombe dans le filet général : 500, et le J/A ne sait
    // pas quoi corriger. C'est le défaut qui a valu un 500 en prod sur les parties genrées.
    resolveReferee.mockResolvedValue(true);
    assertRefereeOwnsTournament.mockResolvedValue(undefined);
    importRegistrations.mockRejectedValue(new Error('IMPORT_TOO_LARGE'));
    const res = await request(app).post(`${base}/tournaments/t1/registrations/import`).set(auth).send({ rows: [] });
    expect(res.status).toBe(413);
    expect(res.body.error).toBe('IMPORT_TOO_LARGE');
  });
});
