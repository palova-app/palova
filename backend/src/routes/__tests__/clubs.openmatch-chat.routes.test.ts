import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';

// jest.mock est hissé avant les imports — les fonctions partagées vivent dans la closure
// de la factory et sont donc les mêmes références quel que soit le nombre de `new …()`.
jest.mock('../../services/match/openMatch.service', () => {
  const listOpenMatches  = jest.fn().mockResolvedValue([]);
  const getOpenMatch     = jest.fn().mockResolvedValue({ id: 'match-1' });
  const joinOpenMatch    = jest.fn().mockResolvedValue({});
  const setTeams         = jest.fn().mockResolvedValue({ id: 'match-1' });
  const confirmParticipantPayment = jest.fn().mockResolvedValue(undefined);
  const confirmParticipantPaymentFromClient = jest.fn().mockResolvedValue(undefined);
  return {
    OpenMatchService: jest.fn().mockImplementation(() => ({
      listOpenMatches,
      getOpenMatch,
      joinOpenMatch,
      leaveOpenMatch:      jest.fn().mockResolvedValue({}),
      removeOpenMatchPlayer: jest.fn().mockResolvedValue({}),
      addOpenMatchPlayer:  jest.fn().mockResolvedValue({}),
      setTeams,
      confirmParticipantPayment,
      confirmParticipantPaymentFromClient,
    })),
  };
});

jest.mock('../../services/chat/openMatchChat.service', () => {
  const stubMsg = { id: 'msg-1', body: 'hi', createdAt: '2026-01-01T10:00:00.000Z', deleted: false, author: { userId: 'u1', firstName: 'A', lastName: 'B', avatarUrl: null } };
  const listMessages           = jest.fn().mockResolvedValue([]);
  const postMessage            = jest.fn().mockResolvedValue(stubMsg);
  const postImageMessage       = jest.fn().mockResolvedValue({ ...stubMsg, imageUrl: 'match-1/x.jpg' });
  const imagePathFor           = jest.fn().mockResolvedValue({ absPath: '/tmp/match-1/x.jpg', mime: 'image/jpeg' });
  const editMessage            = jest.fn().mockResolvedValue({ ...stubMsg, body: 'edité', edited: true });
  const deleteMessage          = jest.fn().mockResolvedValue({ ...stubMsg, body: '', deleted: true });
  const assertChatAccessPublic = jest.fn().mockResolvedValue(undefined);
  return {
    OpenMatchChatService: jest.fn().mockImplementation(() => ({
      assertChatAccessPublic,
      listMessages,
      postMessage,
      postImageMessage,
      imagePathFor,
      editMessage,
      deleteMessage,
    })),
  };
});

const reportImpl = jest.fn().mockResolvedValue({ id: 'rep-1' });
jest.mock('../../services/chat/moderation.service', () => ({
  ModerationService: jest.fn().mockImplementation(() => ({
    reportOpenMatchMessage: (...a: unknown[]) => reportImpl(...a),
  })),
}));

import app from '../../app';
import { OpenMatchService }     from '../../services/match/openMatch.service';
import { OpenMatchChatService } from '../../services/chat/openMatchChat.service';

const SECRET = process.env.JWT_SECRET!;
if (!SECRET) throw new Error('JWT_SECRET manquant dans l\'environnement de test');
const token = () => jwt.sign({ id: 'u1', email: 'test@x.fr' }, SECRET);

// Récupère les références partagées en instanciant une fois les services mockés.
const omInst   = new (OpenMatchService as any)();
const listOpenMatches = omInst.listOpenMatches as jest.Mock;
const getOpenMatch     = omInst.getOpenMatch     as jest.Mock;
const joinOpenMatch    = omInst.joinOpenMatch    as jest.Mock;
const setTeams         = omInst.setTeams         as jest.Mock;
const confirmParticipantPayment = omInst.confirmParticipantPayment as jest.Mock;
const confirmParticipantPaymentFromClient = omInst.confirmParticipantPaymentFromClient as jest.Mock;

const chatInst  = new (OpenMatchChatService as any)();
const listMessages           = chatInst.listMessages           as jest.Mock;
const postMessage            = chatInst.postMessage            as jest.Mock;
const postImageMessage       = chatInst.postImageMessage       as jest.Mock;
const imagePathFor           = chatInst.imagePathFor           as jest.Mock;
const editMessage            = chatInst.editMessage            as jest.Mock;
const deleteMessage          = chatInst.deleteMessage          as jest.Mock;

const SLUG     = 'arena';
const MATCH_ID = 'match-1';
const base     = `/api/clubs/${SLUG}/open-matches/${MATCH_ID}`;

const stubMsg = { id: 'msg-1', body: 'hi', createdAt: '2026-01-01T10:00:00.000Z', deleted: false, author: { userId: 'u1', firstName: 'A', lastName: 'B', avatarUrl: null } };

beforeEach(() => {
  jest.clearAllMocks();
  // Restaure les valeurs par défaut après clearAllMocks (qui efface les calls mais pas les implémentations).
  listOpenMatches.mockResolvedValue([]);
  getOpenMatch.mockResolvedValue({ id: MATCH_ID });
  joinOpenMatch.mockResolvedValue({});
  setTeams.mockResolvedValue({ id: MATCH_ID });
  confirmParticipantPayment.mockResolvedValue(undefined);
  confirmParticipantPaymentFromClient.mockResolvedValue(undefined);
  prismaMock.reservationParticipant.findUnique.mockResolvedValue({ id: 'p-1' } as any);
  listMessages.mockResolvedValue([]);
  postMessage.mockResolvedValue(stubMsg);
  postImageMessage.mockResolvedValue({ ...stubMsg, imageUrl: 'match-1/x.jpg' });
  imagePathFor.mockResolvedValue({ absPath: '/tmp/match-1/x.jpg', mime: 'image/jpeg' });
  editMessage.mockResolvedValue({ ...stubMsg, body: 'edité', edited: true });
  deleteMessage.mockResolvedValue({ ...stubMsg, body: '', deleted: true });
});

// ─── Teams (réorganisation par l'organisateur) ────────────────────────────────

describe('POST /api/clubs/:slug/open-matches/:id/participants/teams', () => {
  it('200 — appelle setTeams(slug, id, userId, teams) (sans slots)', async () => {
    const teams = { u1: 1, u2: 2, u3: 1, u4: 2 };
    const res = await request(app)
      .post(`${base}/participants/teams`)
      .set('Authorization', `Bearer ${token()}`)
      .send({ teams });
    expect(res.status).toBe(200);
    expect(setTeams).toHaveBeenCalledWith(SLUG, MATCH_ID, 'u1', teams, undefined);
  });

  it('200 — transmet aussi les places (slots) quand fournies', async () => {
    const teams = { u1: 1, u2: 2, u3: 1, u4: 2 };
    const slots = { u1: 0, u2: 0, u3: 1, u4: 1 };
    const res = await request(app)
      .post(`${base}/participants/teams`)
      .set('Authorization', `Bearer ${token()}`)
      .send({ teams, slots });
    expect(res.status).toBe(200);
    expect(setTeams).toHaveBeenCalledWith(SLUG, MATCH_ID, 'u1', teams, slots);
  });

  it('400 — deux joueurs sur la même place (TEAM_SLOT_TAKEN) est mappé', async () => {
    setTeams.mockRejectedValue(new Error('TEAM_SLOT_TAKEN'));
    const res = await request(app)
      .post(`${base}/participants/teams`)
      .set('Authorization', `Bearer ${token()}`)
      .send({ teams: { u1: 1, u2: 1 }, slots: { u1: 0, u2: 0 } });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('TEAM_SLOT_TAKEN');
  });

  it('400 — un côté sur-rempli (TEAM_SIDE_FULL) est mappé', async () => {
    setTeams.mockRejectedValue(new Error('TEAM_SIDE_FULL'));
    const res = await request(app)
      .post(`${base}/participants/teams`)
      .set('Authorization', `Bearer ${token()}`)
      .send({ teams: { u1: 1, u2: 1, u3: 1, u4: 2 } });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('TEAM_SIDE_FULL');
  });

  it('401 sans token', async () => {
    const res = await request(app).post(`${base}/participants/teams`).send({ teams: {} });
    expect(res.status).toBe(401);
    expect(setTeams).not.toHaveBeenCalled();
  });
});

// ─── Join (place ciblée) ──────────────────────────────────────────────────────

describe('POST /api/clubs/:slug/open-matches/:id/join', () => {
  it('relaie la place ciblée { team, slot } au service', async () => {
    const res = await request(app)
      .post(`${base}/join`)
      .set('Authorization', `Bearer ${token()}`)
      .send({ team: 2, slot: 1 });
    expect(res.status).toBe(200);
    expect(joinOpenMatch).toHaveBeenCalledWith(SLUG, MATCH_ID, 'u1', { team: 2, slot: 1 }, { settle: 'CLUB' });
  });

  it('sans body → cible undefined, règlement au club par défaut (comportement historique)', async () => {
    const res = await request(app)
      .post(`${base}/join`)
      .set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(joinOpenMatch).toHaveBeenCalledWith(SLUG, MATCH_ID, 'u1', undefined, { settle: 'CLUB' });
  });

  it('settle: "ONLINE" est relayé au service', async () => {
    const res = await request(app)
      .post(`${base}/join`)
      .set('Authorization', `Bearer ${token()}`)
      .send({ settle: 'ONLINE' });
    expect(res.status).toBe(200);
    expect(joinOpenMatch).toHaveBeenCalledWith(SLUG, MATCH_ID, 'u1', undefined, { settle: 'ONLINE' });
  });

  it('une valeur de settle inconnue retombe sur CLUB', async () => {
    const res = await request(app)
      .post(`${base}/join`)
      .set('Authorization', `Bearer ${token()}`)
      .send({ settle: 'BITCOIN' });
    expect(res.status).toBe(200);
    expect(joinOpenMatch).toHaveBeenCalledWith(SLUG, MATCH_ID, 'u1', undefined, { settle: 'CLUB' });
  });

  it('TEAM_SLOT_TAKEN → 400', async () => {
    joinOpenMatch.mockRejectedValue(new Error('TEAM_SLOT_TAKEN'));
    const res = await request(app)
      .post(`${base}/join`)
      .set('Authorization', `Bearer ${token()}`)
      .send({ team: 1, slot: 0 });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('TEAM_SLOT_TAKEN');
  });
});

// ─── Confirmation du règlement en ligne d'un participant ──────────────────────
// Logique propre à la ROUTE (résolution du participant de l'APPELANT, pas testée au
// niveau service, + délégation à la variante vérifiée) : la vérification du PaymentIntent
// auprès de Stripe elle-même est couverte par openMatch.service.test.ts
// (`confirmParticipantPaymentFromClient`).
//
// La route DOIT passer par la variante vérifiée : l'ancienne appelait `confirmParticipantPayment`
// directement, faisant confiance sur parole à un `stripePaymentIntentId` fourni par le client —
// n'importe quel membre connecté pouvait ainsi marquer sa part payée avec une chaîne inventée.

describe('POST /api/clubs/:slug/open-matches/:id/participants/me/confirm-payment', () => {
  it('200 — résout le participant du joueur APPELANT (pas un id fourni par le client) et délègue à confirmParticipantPaymentFromClient', async () => {
    prismaMock.reservationParticipant.findUnique.mockResolvedValue({ id: 'p-1' } as any);
    const res = await request(app)
      .post(`${base}/participants/me/confirm-payment`)
      .set('Authorization', `Bearer ${token()}`)
      .send({ stripePaymentIntentId: 'pi_1' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(prismaMock.reservationParticipant.findUnique).toHaveBeenCalledWith({
      where: { reservationId_userId: { reservationId: MATCH_ID, userId: 'u1' } },
      select: { id: true },
    });
    expect(confirmParticipantPaymentFromClient).toHaveBeenCalledWith('p-1', 'u1', 'pi_1');
    // La route ne doit JAMAIS appeler la méthode non vérifiée directement.
    expect(confirmParticipantPayment).not.toHaveBeenCalled();
  });

  it('400 — sans stripePaymentIntentId (VALIDATION_ERROR), le service n’est pas appelé', async () => {
    const res = await request(app)
      .post(`${base}/participants/me/confirm-payment`)
      .set('Authorization', `Bearer ${token()}`)
      .send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(confirmParticipantPaymentFromClient).not.toHaveBeenCalled();
  });

  // `[]` est truthy et se réduisait en chaîne vide via asString : le Payment était écrit avec un
  // identifiant Stripe inexploitable (même piège déjà corrigé sur tournaments.ts).
  it('400 — sans stripePaymentIntentId n est pas une chaîne (VALIDATION_ERROR)', async () => {
    const res = await request(app)
      .post(`${base}/participants/me/confirm-payment`)
      .set('Authorization', `Bearer ${token()}`)
      .send({ stripePaymentIntentId: [] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(confirmParticipantPaymentFromClient).not.toHaveBeenCalled();
  });

  it('404 — l’appelant n’est pas participant de cette partie (PARTICIPANT_NOT_FOUND)', async () => {
    prismaMock.reservationParticipant.findUnique.mockResolvedValue(null);
    const res = await request(app)
      .post(`${base}/participants/me/confirm-payment`)
      .set('Authorization', `Bearer ${token()}`)
      .send({ stripePaymentIntentId: 'pi_1' });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('PARTICIPANT_NOT_FOUND');
    expect(confirmParticipantPaymentFromClient).not.toHaveBeenCalled();
  });

  it('401 sans token', async () => {
    const res = await request(app)
      .post(`${base}/participants/me/confirm-payment`)
      .send({ stripePaymentIntentId: 'pi_1' });
    expect(res.status).toBe(401);
    expect(confirmParticipantPaymentFromClient).not.toHaveBeenCalled();
  });

  // Mapping des refus du service (Stripe revérifié) vers un statut HTTP exploitable par
  // l'écran — pas un 500 muet.
  it.each([
    ['STRIPE_NOT_CONFIGURED', 409],
    ['NOT_PAYABLE', 409],
    ['PAYMENT_INTENT_MISMATCH', 409],
    ['UNAUTHORIZED', 403],
    ['PARTICIPANT_NOT_FOUND', 404],
  ])('%s renvoyé par le service → %i', async (code, status) => {
    confirmParticipantPaymentFromClient.mockRejectedValue(new Error(code));
    const res = await request(app)
      .post(`${base}/participants/me/confirm-payment`)
      .set('Authorization', `Bearer ${token()}`)
      .send({ stripePaymentIntentId: 'pi_1' });
    expect(res.status).toBe(status);
    expect(res.body.error).toBe(code);
  });
});

// ─── Chat — messages ──────────────────────────────────────────────────────────

describe('GET /api/clubs/:slug/open-matches/:id/chat/messages', () => {
  it('200 — renvoie le tableau produit par listMessages', async () => {
    const msgs = [stubMsg];
    listMessages.mockResolvedValue(msgs);
    const res = await request(app)
      .get(`${base}/chat/messages`)
      .set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(msgs);
    expect(listMessages).toHaveBeenCalledWith(SLUG, MATCH_ID, 'u1');
  });

  it('401 sans token', async () => {
    const res = await request(app).get(`${base}/chat/messages`);
    expect(res.status).toBe(401);
  });
});

describe('POST /api/clubs/:slug/open-matches/:id/chat/messages', () => {
  it('200 — appelle postMessage(slug, id, userId, body)', async () => {
    const res = await request(app)
      .post(`${base}/chat/messages`)
      .set('Authorization', `Bearer ${token()}`)
      .send({ body: 'hi' });
    expect(res.status).toBe(200);
    expect(postMessage).toHaveBeenCalledWith(SLUG, MATCH_ID, 'u1', 'hi');
  });
});

describe('POST /api/clubs/:slug/open-matches/:id/chat/images', () => {
  it('200 — multipart → postImageMessage avec le fichier uploadé', async () => {
    const res = await request(app)
      .post(`${base}/chat/images`)
      .set('Authorization', `Bearer ${token()}`)
      .field('body', 'légende')
      .attach('image', Buffer.from([0xff, 0xd8, 0xff]), { filename: 'p.jpg', contentType: 'image/jpeg' });
    expect(res.status).toBe(200);
    expect(postImageMessage).toHaveBeenCalledWith(
      SLUG, MATCH_ID, 'u1',
      expect.objectContaining({ mimetype: 'image/jpeg' }), 'légende',
    );
  });

  it('400 sans fichier joint', async () => {
    const res = await request(app)
      .post(`${base}/chat/images`)
      .set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(400);
    expect(postImageMessage).not.toHaveBeenCalled();
  });

  it('401 sans token', async () => {
    const res = await request(app)
      .post(`${base}/chat/images`)
      .attach('image', Buffer.from([0xff, 0xd8, 0xff]), { filename: 'p.jpg', contentType: 'image/jpeg' });
    expect(res.status).toBe(401);
  });
});

describe('GET /api/clubs/:slug/open-matches/:id/chat/messages/:messageId/image', () => {
  it('401 sans token en query', async () => {
    const res = await request(app).get(`${base}/chat/messages/msg-1/image`);
    expect(res.status).toBe(401);
    expect(imagePathFor).not.toHaveBeenCalled();
  });

  it('404 quand imagePathFor lève MESSAGE_NOT_FOUND', async () => {
    imagePathFor.mockRejectedValue(new Error('MESSAGE_NOT_FOUND'));
    const res = await request(app).get(`${base}/chat/messages/msg-1/image?token=${token()}`);
    expect(res.status).toBe(404);
  });

  it('délègue à imagePathFor(slug, id, userId, messageId)', async () => {
    await request(app).get(`${base}/chat/messages/msg-1/image?token=${token()}`);
    expect(imagePathFor).toHaveBeenCalledWith(SLUG, MATCH_ID, 'u1', 'msg-1');
  });
});

describe('PATCH /api/clubs/:slug/open-matches/:id/chat/messages/:messageId', () => {
  it('200 — appelle editMessage(slug, id, userId, messageId, body)', async () => {
    const res = await request(app)
      .patch(`${base}/chat/messages/msg-1`)
      .set('Authorization', `Bearer ${token()}`)
      .send({ body: 'edité' });
    expect(res.status).toBe(200);
    expect(res.body.edited).toBe(true);
    expect(editMessage).toHaveBeenCalledWith(SLUG, MATCH_ID, 'u1', 'msg-1', 'edité');
  });

  it('401 sans token', async () => {
    const res = await request(app).patch(`${base}/chat/messages/msg-1`).send({ body: 'x' });
    expect(res.status).toBe(401);
  });
});

describe('DELETE /api/clubs/:slug/open-matches/:id/chat/messages/:messageId', () => {
  it('200 — appelle deleteMessage(slug, id, userId, messageId)', async () => {
    const res = await request(app)
      .delete(`${base}/chat/messages/msg-1`)
      .set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(deleteMessage).toHaveBeenCalledWith(SLUG, MATCH_ID, 'u1', 'msg-1');
  });
});

// ─── Error mapping ────────────────────────────────────────────────────────────

describe('Error mapping', () => {
  it('CHAT_FORBIDDEN → 403', async () => {
    listMessages.mockRejectedValue(new Error('CHAT_FORBIDDEN'));
    const res = await request(app)
      .get(`${base}/chat/messages`)
      .set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('CHAT_FORBIDDEN');
  });

  it('MATCH_NOT_JOINABLE → 409', async () => {
    joinOpenMatch.mockRejectedValue(new Error('MATCH_NOT_JOINABLE'));
    const res = await request(app)
      .post(`${base}/join`)
      .set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('MATCH_NOT_JOINABLE');
  });

  it('VALIDATION_ERROR → 400', async () => {
    postMessage.mockRejectedValue(new Error('VALIDATION_ERROR'));
    const res = await request(app)
      .post(`${base}/chat/messages`)
      .set('Authorization', `Bearer ${token()}`)
      .send({ body: '' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
  });

  it('MESSAGE_NOT_FOUND → 404', async () => {
    deleteMessage.mockRejectedValue(new Error('MESSAGE_NOT_FOUND'));
    const res = await request(app)
      .delete(`${base}/chat/messages/msg-x`)
      .set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('MESSAGE_NOT_FOUND');
  });

  it('NOT_ALLOWED → 403', async () => {
    deleteMessage.mockRejectedValue(new Error('NOT_ALLOWED'));
    const res = await request(app)
      .delete(`${base}/chat/messages/msg-x`)
      .set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('NOT_ALLOWED');
  });
});

// Le compteur de non-lus et le marquage de lecture ont quitté ces routes pour la boîte de
// réception unique (GET/POST /api/me/inbox*, cf. routes/__tests__/inbox.routes.test.ts) —
// unreadCount(slug, userId) et markRead(slug, id, userId) n'existent plus sur ce service.

// ─── SSE stream (on ne teste que le garde d'auth) ────────────────────────────

describe('GET /api/clubs/:slug/open-matches/:id/chat/stream (SSE)', () => {
  it('401 sans token query param', async () => {
    const res = await request(app).get(`${base}/chat/stream`);
    expect(res.status).toBe(401);
  });
});

describe('lecture publique de la liste', () => {
  const list = `/api/clubs/${SLUG}/open-matches`;

  it('GET sans Authorization → 200 + liste, viewer null (anonyme)', async () => {
    listOpenMatches.mockResolvedValue([{ id: 'm1' }]);
    const res = await request(app).get(list);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ id: 'm1' }]);
    expect(listOpenMatches).toHaveBeenCalledWith(SLUG, null);
  });

  it('GET avec Authorization → 200 + userId transmis', async () => {
    const res = await request(app).get(list).set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(listOpenMatches).toHaveBeenCalledWith(SLUG, 'u1');
  });

  it('POST /join sans Authorization reste protégé → 401', async () => {
    const res = await request(app).post(`${list}/${MATCH_ID}/join`);
    expect(res.status).toBe(401);
    expect(joinOpenMatch).not.toHaveBeenCalled();
  });
});

describe('GET /api/clubs/:slug/open-matches/:id', () => {
  it('200 en public (sans token) et délègue au service', async () => {
    (getOpenMatch as jest.Mock).mockResolvedValue({ id: 'm1', resourceName: 'Court 1' });
    const res = await request(app).get('/api/clubs/demo/open-matches/m1');
    expect(res.status).toBe(200);
    expect(res.body.id).toBe('m1');
    expect(getOpenMatch).toHaveBeenCalledWith('demo', 'm1', null);
  });

  it('404 quand le service lève RESERVATION_NOT_FOUND', async () => {
    (getOpenMatch as jest.Mock).mockRejectedValue(new Error('RESERVATION_NOT_FOUND'));
    const res = await request(app).get('/api/clubs/demo/open-matches/nope');
    expect(res.status).toBe(404);
  });
});

describe('POST /api/clubs/:slug/open-matches/:id/chat/messages/:messageId/report', () => {
  const reportUrl = `/api/clubs/${SLUG}/open-matches/${MATCH_ID}/chat/messages/m1/report`;
  beforeEach(() => { reportImpl.mockReset().mockResolvedValue({ id: 'rep-1' }); });

  it('401 sans token', async () => {
    const res = await request(app).post(reportUrl).send({ reason: 'SPAM' });
    expect(res.status).toBe(401);
  });

  it('200 avec un token valide', async () => {
    const res = await request(app).post(reportUrl)
      .set('Authorization', `Bearer ${token()}`).send({ reason: 'SPAM', detail: 'gênant' });
    expect(res.status).toBe(200);
    expect(reportImpl).toHaveBeenCalledWith(SLUG, MATCH_ID, 'm1', 'u1', { reason: 'SPAM', detail: 'gênant' });
  });

  it('429 quand le service lève RATE_LIMITED', async () => {
    reportImpl.mockRejectedValue(new Error('RATE_LIMITED'));
    const res = await request(app).post(reportUrl)
      .set('Authorization', `Bearer ${token()}`).send({ reason: 'SPAM' });
    expect(res.status).toBe(429);
  });

  it('400 quand le service lève VALIDATION_ERROR', async () => {
    reportImpl.mockRejectedValue(new Error('VALIDATION_ERROR'));
    const res = await request(app).post(reportUrl)
      .set('Authorization', `Bearer ${token()}`).send({ reason: 'NAWAK' });
    expect(res.status).toBe(400);
  });
});
