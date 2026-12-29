import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';

// --- Mock ciblé : groupChatService (singleton importé par admin.ts) ---
const toggleEnabled = jest.fn();
jest.mock('../../services/chat/groupChat.service', () => ({
  groupChatService: { toggleEnabled: (...a: unknown[]) => toggleEnabled(...a) },
}));

import app from '../../app';

const SECRET = process.env.JWT_SECRET!;
if (!SECRET) throw new Error('JWT_SECRET manquant');
const token = jwt.sign({ id: 'staff-1', email: 'staff@x.fr' }, SECRET, { expiresIn: '1h' });
const auth = { Authorization: `Bearer ${token}` };
const base = '/api/clubs/club-1/admin';

// Garde du routeur admin : requireClubMember('STAFF') lit clubMember.findUnique.
// Ces routes doivent rester accessibles à un simple STAFF (pas de gate ADMIN ajouté).
beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.clubMember.findUnique.mockResolvedValue({ userId: 'staff-1', clubId: 'club-1', role: 'STAFF' } as any);
  toggleEnabled.mockResolvedValue(undefined);
});

describe('Interrupteur du groupe de chat post-clôture — staff', () => {
  describe('POST /tournaments/:id/group-chat/toggle', () => {
    it('200 — délègue toggleEnabled(clubId, "tournament", id, actorUserId, enabled)', async () => {
      const res = await request(app)
        .post(`${base}/tournaments/t1/group-chat/toggle`)
        .set(auth).send({ enabled: true });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true });
      expect(toggleEnabled).toHaveBeenCalledWith('club-1', 'tournament', 't1', 'staff-1', true);
    });

    it('enabled: false → transmis tel quel (ferme le groupe, jamais de réouverture)', async () => {
      const res = await request(app)
        .post(`${base}/tournaments/t1/group-chat/toggle`)
        .set(auth).send({ enabled: false });
      expect(res.status).toBe(200);
      expect(toggleEnabled).toHaveBeenCalledWith('club-1', 'tournament', 't1', 'staff-1', false);
    });

    it('TOURNAMENT_NOT_FOUND → 404', async () => {
      toggleEnabled.mockRejectedValue(new Error('TOURNAMENT_NOT_FOUND'));
      const res = await request(app)
        .post(`${base}/tournaments/t9/group-chat/toggle`)
        .set(auth).send({ enabled: true });
      expect(res.status).toBe(404);
      expect(res.body.error).toBe('TOURNAMENT_NOT_FOUND');
    });

    it('sans token → 401', async () => {
      const res = await request(app).post(`${base}/tournaments/t1/group-chat/toggle`).send({ enabled: true });
      expect(res.status).toBe(401);
      expect(toggleEnabled).not.toHaveBeenCalled();
    });

    // Le routeur admin gate STAFF globalement : ces routes ne doivent PAS exiger ADMIN.
    it('STAFF (pas ADMIN/OWNER) → accès accordé (pas de gate ADMIN ajouté sur cette route)', async () => {
      const res = await request(app)
        .post(`${base}/tournaments/t1/group-chat/toggle`)
        .set(auth).send({ enabled: true });
      expect(res.status).not.toBe(403);
    });

    // Non-membre du club → bloqué par la garde globale du routeur, avant même d'atteindre la route.
    it('non-membre du club → 403 (garde globale du routeur)', async () => {
      prismaMock.clubMember.findUnique.mockResolvedValue(null as any);
      const res = await request(app)
        .post(`${base}/tournaments/t1/group-chat/toggle`)
        .set(auth).send({ enabled: true });
      expect(res.status).toBe(403);
      expect(toggleEnabled).not.toHaveBeenCalled();
    });
  });

  describe('POST /events/:id/group-chat/toggle', () => {
    it('200 — délègue toggleEnabled(clubId, "event", id, actorUserId, enabled)', async () => {
      const res = await request(app)
        .post(`${base}/events/e1/group-chat/toggle`)
        .set(auth).send({ enabled: true });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true });
      expect(toggleEnabled).toHaveBeenCalledWith('club-1', 'event', 'e1', 'staff-1', true);
    });

    it('enabled: false → transmis tel quel', async () => {
      const res = await request(app)
        .post(`${base}/events/e1/group-chat/toggle`)
        .set(auth).send({ enabled: false });
      expect(res.status).toBe(200);
      expect(toggleEnabled).toHaveBeenCalledWith('club-1', 'event', 'e1', 'staff-1', false);
    });

    it('EVENT_NOT_FOUND → 404', async () => {
      toggleEnabled.mockRejectedValue(new Error('EVENT_NOT_FOUND'));
      const res = await request(app)
        .post(`${base}/events/e9/group-chat/toggle`)
        .set(auth).send({ enabled: true });
      expect(res.status).toBe(404);
      expect(res.body.error).toBe('EVENT_NOT_FOUND');
    });

    it('sans token → 401', async () => {
      const res = await request(app).post(`${base}/events/e1/group-chat/toggle`).send({ enabled: true });
      expect(res.status).toBe(401);
      expect(toggleEnabled).not.toHaveBeenCalled();
    });
  });
});
