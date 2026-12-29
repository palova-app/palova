import '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';

// --- Scaffold : mocks des services à effets de bord au chargement de clubs.ts ---
// (copiés VERBATIM depuis clubs.referee.routes.test.ts / clubs.coach.routes.test.ts)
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

// --- Mock ciblé : ModerationService (classe instanciée au chargement de clubs.ts) ---
const reportOpenMatchMessage = jest.fn().mockResolvedValue({ id: 'rep-1' });
const reportGroupChatMessage = jest.fn().mockResolvedValue({ id: 'rep-gc-1' });
jest.mock('../../services/chat/moderation.service', () => ({
  ModerationService: jest.fn().mockImplementation(() => ({
    reportOpenMatchMessage: (...a: unknown[]) => reportOpenMatchMessage(...a),
    reportGroupChatMessage: (...a: unknown[]) => reportGroupChatMessage(...a),
  })),
}));

// --- Mock ciblé : groupChatService (singleton importé par clubs.ts) ---
const getGroupChat      = jest.fn();
const postMessage       = jest.fn();
const postImageMessage  = jest.fn();
const imagePathFor      = jest.fn();
const toggleEnabled     = jest.fn();
jest.mock('../../services/chat/groupChat.service', () => ({
  groupChatService: {
    getGroupChat:     (...a: unknown[]) => getGroupChat(...a),
    postMessage:      (...a: unknown[]) => postMessage(...a),
    postImageMessage: (...a: unknown[]) => postImageMessage(...a),
    imagePathFor:     (...a: unknown[]) => imagePathFor(...a),
    toggleEnabled:    (...a: unknown[]) => toggleEnabled(...a),
  },
}));

// --- Mock ciblé : TournamentService (classe instanciée au chargement de clubs.ts) ---
// Seuls resolveReferee + assertRefereeOwnsTournament sont nécessaires ici : la porte J/A de
// l'interrupteur groupe de chat (mêmes 2 étages que la table de marque, Task 8).
const resolveReferee = jest.fn();
const assertRefereeOwnsTournament = jest.fn();
jest.mock('../../services/tournament/tournament.service', () => ({
  TournamentService: jest.fn().mockImplementation(() => ({
    resolveReferee, assertRefereeOwnsTournament,
    listPublicByClubSlug: jest.fn().mockResolvedValue([]),
  })),
}));

// --- Mock ciblé : membership (résout le club + adhésion) ---
// resolveActiveClub (lecture, ne crée rien) gate désormais 14 des 18 routes de ce fichier ;
// ensureActiveMembership (crée l'adhésion si absente) ne reste que sur les 4 routes d'ENVOI
// (POST messages/images, tournoi et event) — cf. spec « boîte de réception unique ».
jest.mock('../../services/club/membership', () => ({
  ensureActiveMembership: jest.fn().mockResolvedValue({ id: 'club-1' }),
  resolveActiveClub: jest.fn().mockResolvedValue({ id: 'club-1' }),
}));

import app from '../../app';
import { ensureActiveMembership, resolveActiveClub } from '../../services/club/membership';

const SECRET = process.env.JWT_SECRET!;
if (!SECRET) throw new Error('JWT_SECRET manquant dans l\'environnement de test');
const token = jwt.sign({ id: 'u1', email: 'u1@test.fr' }, SECRET, { expiresIn: '1h' });
const auth = { Authorization: `Bearer ${token}` };

const SLUG = 'demo';
const OBJ_ID = 'obj-1';

const stubView = {
  exists: true, id: 'gc-1', closed: false, closedByName: null,
  messages: [{ id: 'msg-1', authorId: 'u1', authorName: 'A B', authorAvatarUrl: null, body: 'hi', imageUrl: null, createdAt: '2026-01-01T10:00:00.000Z', editedAt: null, deleted: false }],
};
const stubMsg = { id: 'msg-1', authorId: 'u1', authorName: 'A B', authorAvatarUrl: null, body: 'hi', imageUrl: null, createdAt: '2026-01-01T10:00:00.000Z', editedAt: null, deleted: false };

beforeEach(() => {
  jest.clearAllMocks();
  (ensureActiveMembership as jest.Mock).mockResolvedValue({ id: 'club-1' });
  (resolveActiveClub as jest.Mock).mockResolvedValue({ id: 'club-1' });
  getGroupChat.mockResolvedValue(stubView);
  postMessage.mockResolvedValue(stubMsg);
  postImageMessage.mockResolvedValue({ ...stubMsg, imageUrl: 'gc-1/x.jpg' });
  imagePathFor.mockResolvedValue({ absPath: '/tmp/gc-1/x.jpg', mime: 'image/jpeg' });
  reportOpenMatchMessage.mockResolvedValue({ id: 'rep-1' });
  reportGroupChatMessage.mockResolvedValue({ id: 'rep-gc-1' });
  toggleEnabled.mockResolvedValue(undefined);
});

// ─── Tournoi ────────────────────────────────────────────────────────────────

describe('GET /api/clubs/:slug/tournaments/:id/group-chat/messages', () => {
  it('200 — délègue à getGroupChat(clubId, "tournament", id, userId)', async () => {
    const res = await request(app).get(`/api/clubs/${SLUG}/tournaments/${OBJ_ID}/group-chat/messages`).set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(stubView);
    expect(resolveActiveClub).toHaveBeenCalledWith(SLUG, 'u1');
    expect(getGroupChat).toHaveBeenCalledWith('club-1', 'tournament', OBJ_ID, 'u1');
  });

  it('401 sans token', async () => {
    const res = await request(app).get(`/api/clubs/${SLUG}/tournaments/${OBJ_ID}/group-chat/messages`);
    expect(res.status).toBe(401);
    expect(getGroupChat).not.toHaveBeenCalled();
  });

  it('TOURNAMENT_NOT_FOUND → 404', async () => {
    getGroupChat.mockRejectedValue(new Error('TOURNAMENT_NOT_FOUND'));
    const res = await request(app).get(`/api/clubs/${SLUG}/tournaments/${OBJ_ID}/group-chat/messages`).set(auth);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('TOURNAMENT_NOT_FOUND');
  });
});

describe('POST /api/clubs/:slug/tournaments/:id/group-chat/messages', () => {
  it('200 — happy path, appelle postMessage(clubId, "tournament", id, userId, body)', async () => {
    const res = await request(app)
      .post(`/api/clubs/${SLUG}/tournaments/${OBJ_ID}/group-chat/messages`)
      .set(auth).send({ body: 'salut' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual(stubMsg);
    expect(postMessage).toHaveBeenCalledWith('club-1', 'tournament', OBJ_ID, 'u1', 'salut');
  });

  it('GROUP_CHAT_NOT_A_MEMBER → 403', async () => {
    postMessage.mockRejectedValue(new Error('GROUP_CHAT_NOT_A_MEMBER'));
    const res = await request(app)
      .post(`/api/clubs/${SLUG}/tournaments/${OBJ_ID}/group-chat/messages`)
      .set(auth).send({ body: 'salut' });
    // Code distinct du NOT_A_MEMBER partagé follow/friendship (404) : le groupe de chat
    // veut son propre 403, cf. spec §6 — ne pas mélanger les erreurs des 2 features.
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('GROUP_CHAT_NOT_A_MEMBER');
  });

  it('GROUP_CHAT_CLOSED → 409', async () => {
    postMessage.mockRejectedValue(new Error('GROUP_CHAT_CLOSED'));
    const res = await request(app)
      .post(`/api/clubs/${SLUG}/tournaments/${OBJ_ID}/group-chat/messages`)
      .set(auth).send({ body: 'salut' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('GROUP_CHAT_CLOSED');
  });

  it('GROUP_CHAT_NOT_FOUND → 404', async () => {
    postMessage.mockRejectedValue(new Error('GROUP_CHAT_NOT_FOUND'));
    const res = await request(app)
      .post(`/api/clubs/${SLUG}/tournaments/${OBJ_ID}/group-chat/messages`)
      .set(auth).send({ body: 'salut' });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('GROUP_CHAT_NOT_FOUND');
  });

  it('401 sans token', async () => {
    const res = await request(app).post(`/api/clubs/${SLUG}/tournaments/${OBJ_ID}/group-chat/messages`).send({ body: 'x' });
    expect(res.status).toBe(401);
    expect(postMessage).not.toHaveBeenCalled();
  });
});

describe('POST /api/clubs/:slug/tournaments/:id/group-chat/images', () => {
  it('200 — multipart → postImageMessage avec le fichier uploadé', async () => {
    const res = await request(app)
      .post(`/api/clubs/${SLUG}/tournaments/${OBJ_ID}/group-chat/images`)
      .set(auth)
      .field('body', 'légende')
      .attach('image', Buffer.from([0xff, 0xd8, 0xff]), { filename: 'p.jpg', contentType: 'image/jpeg' });
    expect(res.status).toBe(200);
    expect(postImageMessage).toHaveBeenCalledWith(
      'club-1', 'tournament', OBJ_ID, 'u1',
      expect.objectContaining({ mimetype: 'image/jpeg' }), 'légende',
    );
  });

  it('400 sans fichier joint', async () => {
    const res = await request(app)
      .post(`/api/clubs/${SLUG}/tournaments/${OBJ_ID}/group-chat/images`)
      .set(auth);
    expect(res.status).toBe(400);
    expect(postImageMessage).not.toHaveBeenCalled();
  });

  it('401 sans token', async () => {
    const res = await request(app)
      .post(`/api/clubs/${SLUG}/tournaments/${OBJ_ID}/group-chat/images`)
      .attach('image', Buffer.from([0xff, 0xd8, 0xff]), { filename: 'p.jpg', contentType: 'image/jpeg' });
    expect(res.status).toBe(401);
  });
});

describe('GET /api/clubs/:slug/tournaments/:id/group-chat/messages/:messageId/image', () => {
  it('401 sans token en query', async () => {
    const res = await request(app).get(`/api/clubs/${SLUG}/tournaments/${OBJ_ID}/group-chat/messages/msg-1/image`);
    expect(res.status).toBe(401);
    expect(imagePathFor).not.toHaveBeenCalled();
  });

  it('404 quand imagePathFor lève MESSAGE_NOT_FOUND', async () => {
    imagePathFor.mockRejectedValue(new Error('MESSAGE_NOT_FOUND'));
    const res = await request(app).get(`/api/clubs/${SLUG}/tournaments/${OBJ_ID}/group-chat/messages/msg-1/image?token=${token}`);
    expect(res.status).toBe(404);
  });

  // Gap 3 (revue holistique post-Task 18) : cette route dérive userId d'un JWT en query (pas
  // authMiddleware, <img src> ne peut pas poser d'en-tête Authorization) et appelait imagePathFor
  // directement — imagePathFor vérifie l'appartenance au GROUPE (GroupChatMember) mais jamais que
  // l'appelant est encore membre ACTIF du club. Un joueur bloqué depuis pouvait donc encore
  // récupérer les photos. resolveActiveClub gate désormais, comme les 5 routes sœurs (lecture).
  it('404 quand resolveActiveClub rejette (ex-membre bloqué depuis) — imagePathFor jamais appelé', async () => {
    (resolveActiveClub as jest.Mock).mockRejectedValue(new Error('MEMBERSHIP_BLOCKED'));
    const res = await request(app).get(`/api/clubs/${SLUG}/tournaments/${OBJ_ID}/group-chat/messages/msg-1/image?token=${token}`);
    expect(res.status).toBe(404);
    expect(resolveActiveClub).toHaveBeenCalledWith(SLUG, 'u1');
    expect(imagePathFor).not.toHaveBeenCalled();
  });

  // Régression sur le chemin heureux : la nouvelle garde ne doit pas empêcher la délégation.
  // (Pas d'assertion sur res.status ici : imagePathFor est mocké mais res.sendFile tente
  // ensuite de lire un fichier réel sur disque qui n'existe pas dans ce test — hors-sujet du
  // gap, seule la délégation resolveActiveClub → imagePathFor nous intéresse.)
  it('happy path : vérifie l’appartenance club AVANT de déléguer à imagePathFor (régression)', async () => {
    await request(app).get(`/api/clubs/${SLUG}/tournaments/${OBJ_ID}/group-chat/messages/msg-1/image?token=${token}`);
    expect(resolveActiveClub).toHaveBeenCalledWith(SLUG, 'u1');
    expect(imagePathFor).toHaveBeenCalledWith('tournament', OBJ_ID, 'u1', 'msg-1');
  });
});

describe('GET /api/clubs/:slug/tournaments/:id/group-chat/stream (SSE)', () => {
  it('401 sans token query param', async () => {
    const res = await request(app).get(`/api/clubs/${SLUG}/tournaments/${OBJ_ID}/group-chat/stream`);
    expect(res.status).toBe(401);
  });

  it('403 quand resolveActiveClub échoue (accès refusé)', async () => {
    (resolveActiveClub as jest.Mock).mockRejectedValue(new Error('MEMBERSHIP_BLOCKED'));
    const res = await request(app).get(`/api/clubs/${SLUG}/tournaments/${OBJ_ID}/group-chat/stream?token=${token}`);
    expect(res.status).toBe(403);
  });
});

describe('POST /api/clubs/:slug/tournaments/:id/group-chat/messages/:messageId/report', () => {
  it('200 — appelle reportGroupChatMessage(messageId, userId, input) SANS clubId (3 args)', async () => {
    const res = await request(app)
      .post(`/api/clubs/${SLUG}/tournaments/${OBJ_ID}/group-chat/messages/msg-1/report`)
      .set(auth).send({ reason: 'SPAM', detail: 'gênant' });
    expect(res.status).toBe(200);
    expect(reportGroupChatMessage).toHaveBeenCalledWith('msg-1', 'u1', { reason: 'SPAM', detail: 'gênant' });
    expect(reportGroupChatMessage).toHaveBeenCalledTimes(1);
    // Régression : le plan initial documentait par erreur un appel à 4 arguments avec clubId
    // en tête. clubId est dérivé côté service — ne JAMAIS le repasser ici.
    expect(reportGroupChatMessage.mock.calls[0]).toHaveLength(3);
  });

  it('401 sans token', async () => {
    const res = await request(app).post(`/api/clubs/${SLUG}/tournaments/${OBJ_ID}/group-chat/messages/msg-1/report`).send({ reason: 'SPAM' });
    expect(res.status).toBe(401);
    expect(reportGroupChatMessage).not.toHaveBeenCalled();
  });

  it('429 quand le service lève RATE_LIMITED', async () => {
    reportGroupChatMessage.mockRejectedValue(new Error('RATE_LIMITED'));
    const res = await request(app)
      .post(`/api/clubs/${SLUG}/tournaments/${OBJ_ID}/group-chat/messages/msg-1/report`)
      .set(auth).send({ reason: 'SPAM' });
    expect(res.status).toBe(429);
  });

  // Gap 3 (revue holistique post-Task 18) : cette route appelait reportGroupChatMessage
  // directement sans revérifier l'appartenance club COURANTE — reportGroupChatMessage vérifie
  // seulement l'appartenance au GROUPE (GroupChatMember), pas le statut club à jour. Un joueur
  // bloqué depuis pouvait donc encore signaler. Même gate que les 5 routes sœurs désormais.
  it('403 quand resolveActiveClub rejette (ex-membre bloqué depuis) — reportGroupChatMessage jamais appelé', async () => {
    (resolveActiveClub as jest.Mock).mockRejectedValue(new Error('MEMBERSHIP_BLOCKED'));
    const res = await request(app)
      .post(`/api/clubs/${SLUG}/tournaments/${OBJ_ID}/group-chat/messages/msg-1/report`)
      .set(auth).send({ reason: 'SPAM' });
    expect(res.status).toBe(403);
    expect(resolveActiveClub).toHaveBeenCalledWith(SLUG, 'u1');
    expect(reportGroupChatMessage).not.toHaveBeenCalled();
  });
});

describe('POST /api/clubs/:slug/me/referee/tournaments/:id/group-chat/toggle', () => {
  beforeEach(() => {
    resolveReferee.mockResolvedValue(true);
    assertRefereeOwnsTournament.mockResolvedValue(undefined);
  });

  it('200 — délègue toggleEnabled(clubId, "tournament", id, userId, enabled)', async () => {
    const res = await request(app)
      .post(`/api/clubs/${SLUG}/me/referee/tournaments/${OBJ_ID}/group-chat/toggle`)
      .set(auth).send({ enabled: true });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(assertRefereeOwnsTournament).toHaveBeenCalledWith(OBJ_ID, 'club-1', 'u1');
    expect(toggleEnabled).toHaveBeenCalledWith('club-1', 'tournament', OBJ_ID, 'u1', true);
  });

  it('enabled: false → transmis tel quel (ferme le groupe, jamais de réouverture derrière ce flag)', async () => {
    const res = await request(app)
      .post(`/api/clubs/${SLUG}/me/referee/tournaments/${OBJ_ID}/group-chat/toggle`)
      .set(auth).send({ enabled: false });
    expect(res.status).toBe(200);
    expect(toggleEnabled).toHaveBeenCalledWith('club-1', 'tournament', OBJ_ID, 'u1', false);
  });

  // LE test du gate : sans la facette, un membre lambda ne peut pas basculer le groupe.
  it('403 NOT_A_REFEREE sans la facette', async () => {
    resolveReferee.mockResolvedValue(false);
    const res = await request(app)
      .post(`/api/clubs/${SLUG}/me/referee/tournaments/${OBJ_ID}/group-chat/toggle`)
      .set(auth).send({ enabled: true });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('NOT_A_REFEREE');
    expect(toggleEnabled).not.toHaveBeenCalled();
  });

  // Faille du même type que la table de marque : la facette seule ne suffit pas — un J/A
  // actif du club ne doit pas pouvoir basculer le groupe de chat d'un tournoi qui n'est pas
  // le sien (étage 2, TOURNAMENT_NOT_YOURS).
  it('403 TOURNAMENT_NOT_YOURS quand le J/A n\'est pas celui du tournoi', async () => {
    assertRefereeOwnsTournament.mockRejectedValue(new Error('TOURNAMENT_NOT_YOURS'));
    const res = await request(app)
      .post(`/api/clubs/${SLUG}/me/referee/tournaments/trn-autre/group-chat/toggle`)
      .set(auth).send({ enabled: true });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('TOURNAMENT_NOT_YOURS');
    expect(toggleEnabled).not.toHaveBeenCalled();
  });

  it('401 sans token', async () => {
    const res = await request(app)
      .post(`/api/clubs/${SLUG}/me/referee/tournaments/${OBJ_ID}/group-chat/toggle`)
      .send({ enabled: true });
    expect(res.status).toBe(401);
    expect(toggleEnabled).not.toHaveBeenCalled();
  });
});

// ─── Event (subset : symétrie de routage, kind: 'event' bien transmis) ──────

describe('routes group-chat — event (subset)', () => {
  it('GET messages → délègue avec kind "event"', async () => {
    const res = await request(app).get(`/api/clubs/${SLUG}/events/${OBJ_ID}/group-chat/messages`).set(auth);
    expect(res.status).toBe(200);
    expect(getGroupChat).toHaveBeenCalledWith('club-1', 'event', OBJ_ID, 'u1');
  });

  it('POST messages → délègue avec kind "event"', async () => {
    const res = await request(app)
      .post(`/api/clubs/${SLUG}/events/${OBJ_ID}/group-chat/messages`)
      .set(auth).send({ body: 'salut event' });
    expect(res.status).toBe(200);
    expect(postMessage).toHaveBeenCalledWith('club-1', 'event', OBJ_ID, 'u1', 'salut event');
  });

  it('POST images → délègue avec kind "event" et le fichier uploadé', async () => {
    const res = await request(app)
      .post(`/api/clubs/${SLUG}/events/${OBJ_ID}/group-chat/images`)
      .set(auth)
      .attach('image', Buffer.from([0xff, 0xd8, 0xff]), { filename: 'p.jpg', contentType: 'image/jpeg' });
    expect(res.status).toBe(200);
    expect(postImageMessage).toHaveBeenCalledWith(
      'club-1', 'event', OBJ_ID, 'u1',
      expect.objectContaining({ mimetype: 'image/jpeg' }), '',
    );
  });

  it('GET image : token invalide → 401', async () => {
    const res = await request(app).get(`/api/clubs/${SLUG}/events/${OBJ_ID}/group-chat/messages/msg-1/image?token=nope`);
    expect(res.status).toBe(401);
  });

  // Gap 3, miroir event : même garde manquante que côté tournoi sur les 2 routes qui court-
  // circuitaient la vérification (image + report).
  it('GET image : 404 quand resolveActiveClub rejette — imagePathFor jamais appelé', async () => {
    (resolveActiveClub as jest.Mock).mockRejectedValue(new Error('MEMBERSHIP_BLOCKED'));
    const res = await request(app).get(`/api/clubs/${SLUG}/events/${OBJ_ID}/group-chat/messages/msg-1/image?token=${token}`);
    expect(res.status).toBe(404);
    expect(resolveActiveClub).toHaveBeenCalledWith(SLUG, 'u1');
    expect(imagePathFor).not.toHaveBeenCalled();
  });

  it('GET image : happy path délègue à imagePathFor avec kind "event" (régression)', async () => {
    await request(app).get(`/api/clubs/${SLUG}/events/${OBJ_ID}/group-chat/messages/msg-1/image?token=${token}`);
    expect(resolveActiveClub).toHaveBeenCalledWith(SLUG, 'u1');
    expect(imagePathFor).toHaveBeenCalledWith('event', OBJ_ID, 'u1', 'msg-1');
  });

  it('GET stream : sans token → 401', async () => {
    const res = await request(app).get(`/api/clubs/${SLUG}/events/${OBJ_ID}/group-chat/stream`);
    expect(res.status).toBe(401);
  });

  it('POST report → reportGroupChatMessage(messageId, userId, input) sans clubId', async () => {
    const res = await request(app)
      .post(`/api/clubs/${SLUG}/events/${OBJ_ID}/group-chat/messages/msg-1/report`)
      .set(auth).send({ reason: 'SPAM' });
    expect(res.status).toBe(200);
    expect(reportGroupChatMessage).toHaveBeenCalledWith('msg-1', 'u1', { reason: 'SPAM', detail: null });
  });

  it('POST report : 403 quand resolveActiveClub rejette — reportGroupChatMessage jamais appelé', async () => {
    (resolveActiveClub as jest.Mock).mockRejectedValue(new Error('MEMBERSHIP_BLOCKED'));
    const res = await request(app)
      .post(`/api/clubs/${SLUG}/events/${OBJ_ID}/group-chat/messages/msg-1/report`)
      .set(auth).send({ reason: 'SPAM' });
    expect(res.status).toBe(403);
    expect(resolveActiveClub).toHaveBeenCalledWith(SLUG, 'u1');
    expect(reportGroupChatMessage).not.toHaveBeenCalled();
  });

  it('EVENT_NOT_FOUND → 404', async () => {
    getGroupChat.mockRejectedValue(new Error('EVENT_NOT_FOUND'));
    const res = await request(app).get(`/api/clubs/${SLUG}/events/${OBJ_ID}/group-chat/messages`).set(auth);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('EVENT_NOT_FOUND');
  });
});
