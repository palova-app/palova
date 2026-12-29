import request from 'supertest';
import express from 'express';
import { inboxRouter } from '../inbox';
import { inboxService } from '../../services/chat/inbox.service';

jest.mock('../../services/chat/inbox.service', () => ({
  inboxService: { list: jest.fn(), unreadTotal: jest.fn(), markRead: jest.fn() },
}));
jest.mock('../../middleware/auth', () => ({
  authMiddleware: (req: { user?: { id: string } }, _res: unknown, next: () => void) => { req.user = { id: 'u1' }; next(); },
}));

const app = express();
app.use(express.json());
app.use('/api/me', inboxRouter);

describe('routes /api/me/inbox', () => {
  beforeEach(() => jest.clearAllMocks());

  it('GET /inbox rend la liste', async () => {
    (inboxService.list as jest.Mock).mockResolvedValue([{ kind: 'dm', id: 'c1' }]);
    const res = await request(app).get('/api/me/inbox');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ kind: 'dm', id: 'c1' }]);
    expect(inboxService.list).toHaveBeenCalledWith('u1');
  });

  it('GET /inbox/unread rend le total', async () => {
    (inboxService.unreadTotal as jest.Mock).mockResolvedValue({ count: 5 });
    const res = await request(app).get('/api/me/inbox/unread');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ count: 5 });
  });

  it('POST /inbox/read aiguille kind + id + groupKind', async () => {
    (inboxService.markRead as jest.Mock).mockResolvedValue(undefined);
    const res = await request(app).post('/api/me/inbox/read').send({ kind: 'group', id: 't1', groupKind: 'tournament' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(inboxService.markRead).toHaveBeenCalledWith('u1', 'group', 't1', 'tournament');
  });

  it('POST /inbox/read sans body → 400 VALIDATION_ERROR', async () => {
    const res = await request(app).post('/api/me/inbox/read').send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(inboxService.markRead).not.toHaveBeenCalled();
  });

  it('POST /inbox/read rend 400 sur un kind inconnu (propagé par le service)', async () => {
    (inboxService.markRead as jest.Mock).mockRejectedValue(new Error('VALIDATION_ERROR'));
    const res = await request(app).post('/api/me/inbox/read').send({ kind: 'nope', id: 'x' });
    expect(res.status).toBe(400);
  });

  it('POST /inbox/read rend 404 quand la conversation/le groupe/la partie est introuvable', async () => {
    (inboxService.markRead as jest.Mock).mockRejectedValue(new Error('CONVERSATION_NOT_FOUND'));
    const res = await request(app).post('/api/me/inbox/read').send({ kind: 'dm', id: 'c1' });
    expect(res.status).toBe(404);
  });
});
