import '../../__mocks__/prisma';
import express from 'express';
import request from 'supertest';

// clubs.ts instancie beaucoup de services au chargement du module ; on reprend les mocks des
// services à effets de bord du test frère (clubs.match-alerts.routes.test.ts) pour que le
// routeur s'importe proprement, puis on ajoute le mock de SlotAlertService et de l'auth.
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

const create = jest.fn(), listMine = jest.fn(), remove = jest.fn();
jest.mock('../../services/alert/slotAlert.service', () => ({
  SlotAlertService: jest.fn().mockImplementation(() => ({ create, listMine, remove })),
}));

jest.mock('../../middleware/auth', () => ({
  authMiddleware: (req: any, _res: any, next: any) => { req.user = { id: 'u1' }; next(); },
  optionalAuth:  (req: any, _res: any, next: any) => { req.user = { id: 'u1' }; next(); },
}));

import clubsRouter from '../clubs';

const app = express();
app.use(express.json());
app.use('/api/clubs', clubsRouter);

describe('routes slot-alerts', () => {
  beforeEach(() => { create.mockReset(); listMine.mockReset(); remove.mockReset(); });

  it('POST crée une alerte ponctuelle', async () => {
    create.mockResolvedValue({ id: 'sa1' });
    const res = await request(app).post('/api/clubs/arena/slot-alerts')
      .send({ date: '2026-08-14', from: '18:00', to: '21:00' });
    expect(res.status).toBe(200);
    expect(create).toHaveBeenCalledWith('arena', 'u1', { date: '2026-08-14', from: '18:00', to: '21:00' });
  });

  it('POST crée une alerte récurrente', async () => {
    create.mockResolvedValue({ id: 'sa2' });
    await request(app).post('/api/clubs/arena/slot-alerts')
      .send({ recurring: true, daysOfWeek: [1, 3], from: '18:00', to: '21:00', endsAt: '2026-12-31' });
    expect(create).toHaveBeenCalledWith('arena', 'u1', {
      recurring: true, daysOfWeek: [1, 3], from: '18:00', to: '21:00', endsAt: '2026-12-31',
    });
  });

  it('POST rend 409 sur le quota de ponctuelles', async () => {
    create.mockRejectedValue(new Error('SLOT_ALERT_LIMIT_REACHED'));
    const res = await request(app).post('/api/clubs/arena/slot-alerts')
      .send({ date: '2026-08-14', from: '18:00', to: '21:00' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('SLOT_ALERT_LIMIT_REACHED');
  });

  it('POST rend 409 sur le quota de récurrentes (code DISTINCT)', async () => {
    create.mockRejectedValue(new Error('RECURRING_SLOT_ALERT_LIMIT_REACHED'));
    const res = await request(app).post('/api/clubs/arena/slot-alerts')
      .send({ recurring: true, daysOfWeek: [1], from: '18:00', to: '21:00' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('RECURRING_SLOT_ALERT_LIMIT_REACHED');
  });

  it('GET liste et DELETE supprime', async () => {
    listMine.mockResolvedValue([{ id: 'sa1' }]);
    remove.mockResolvedValue({ ok: true });
    expect((await request(app).get('/api/clubs/arena/slot-alerts')).body).toEqual([{ id: 'sa1' }]);
    expect((await request(app).delete('/api/clubs/arena/slot-alerts/sa1')).status).toBe(200);
    expect(remove).toHaveBeenCalledWith('arena', 'u1', 'sa1');
  });
});
