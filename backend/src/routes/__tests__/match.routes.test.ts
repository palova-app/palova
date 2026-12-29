import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../app';

jest.mock('../../email/notifications', () => ({ __esModule: true, notifyMatchPendingConfirmation: jest.fn(), notifyNewMatchComment: jest.fn(), notifyMatchReminder: jest.fn(), notifyMatchCorrected: jest.fn() }));
const assertRateLimitMock = jest.fn();
jest.mock('../../services/infra/rateLimit', () => ({ assertRateLimit: (...a: unknown[]) => assertRateLimitMock(...a) }));

if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET manquant');
const token = (id = 'u1') => jwt.sign({ id, email: 'x@x.fr' }, process.env.JWT_SECRET!);

beforeEach(() => {
  jest.clearAllMocks();
  // ⚠️ `clearAllMocks` efface les APPELS, pas les IMPLÉMENTATIONS : un test qui pose
  // `mockRejectedValue` sur le rate-limit le laisse en place pour tout le reste du fichier,
  // et les suivants prennent un 429 inexplicable.
  assertRateLimitMock.mockResolvedValue(undefined);
});

describe('POST /api/reservations/:id/match', () => {
  it('401 sans token', async () => {
    const res = await request(app).post('/api/reservations/r1/match').send({});
    expect(res.status).toBe(401);
  });

  it('409 si un match existe déjà', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue({
      id: 'r1', type: 'COURT', status: 'CONFIRMED', startTime: new Date('2020-01-01T00:00:00Z'),
      resource: { clubId: 'c1', clubSport: { sportId: 'sport-padel', sport: { key: 'padel' } }, club: { levelSystemEnabled: true } },
      participants: [{ userId: 'u1' }, { userId: 'u2' }, { userId: 'u3' }, { userId: 'u4' }],
    } as any);
    prismaMock.match.findFirst.mockResolvedValue({ id: 'existing' } as any);
    const res = await request(app).post('/api/reservations/r1/match')
      .set('Authorization', `Bearer ${token()}`)
      .send({ teams: { 1: ['u1', 'u2'], 2: ['u3', 'u4'] }, sets: [[6, 4], [6, 3]] });
    expect(res.status).toBe(409);
  });

  it('POST /:id/match → 403 si système de niveau désactivé', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue({
      id: 'r1', type: 'COURT', status: 'CONFIRMED', startTime: new Date('2020-01-01T00:00:00Z'),
      resource: { clubId: 'c1', clubSport: { sportId: 'sport-padel' }, club: { levelSystemEnabled: false } },
      participants: [{ userId: 'u1' }, { userId: 'u2' }, { userId: 'u3' }, { userId: 'u4' }],
    } as any);
    const res = await request(app).post('/api/reservations/r1/match')
      .set('Authorization', `Bearer ${token()}`)
      .send({ teams: { 1: ['u1', 'u2'], 2: ['u3', 'u4'] }, sets: [[6, 4], [6, 3]] });
    expect(res.status).toBe(403);
  });
});

describe('POST /api/matches/:id/confirm', () => {
  it('confirme (200)', async () => {
    prismaMock.match.findUnique.mockResolvedValue({
      id: 'm1', status: 'PENDING',
      players: [
        { userId: 'u1', confirmation: 'CONFIRMED' }, { userId: 'u2', confirmation: 'CONFIRMED' },
        { userId: 'u3', confirmation: 'CONFIRMED' }, { userId: 'u4', confirmation: 'PENDING' },
      ],
    } as any);
    prismaMock.matchPlayer.update.mockResolvedValue({} as any);
    (prismaMock.$transaction as jest.Mock).mockImplementation(async (fn: any) => fn({
      match: { findUnique: jest.fn().mockResolvedValue({ id: 'm1', ratingsAppliedAt: new Date(), players: [], sets: [] }), update: jest.fn() },
      playerRating: { findUnique: jest.fn(), upsert: jest.fn() }, matchPlayer: { update: jest.fn() },
    }));
    const res = await request(app).post('/api/matches/m1/confirm').set('Authorization', `Bearer ${token('u4')}`);
    expect(res.status).toBe(200);
  });
});

describe('GET /api/matches/:id/comments', () => {
  it('renvoie le fil pour un joueur du match', async () => {
    prismaMock.match.findUnique.mockResolvedValue({
      id: 'm1', clubId: 'c1', status: 'DISPUTED', players: [{ userId: 'u1' }],
    } as any);
    prismaMock.matchComment.findMany.mockResolvedValue([] as any);
    prismaMock.clubMember.findMany.mockResolvedValue([] as any);
    const res = await request(app).get('/api/matches/m1/comments').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('DISPUTED');
  });

  it('403 pour un tiers', async () => {
    prismaMock.match.findUnique.mockResolvedValue({ id: 'm1', clubId: 'c1', status: 'DISPUTED', players: [{ userId: 'uX' }] } as any);
    prismaMock.clubMember.findUnique.mockResolvedValue(null as any);
    const res = await request(app).get('/api/matches/m1/comments').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('FORBIDDEN');
  });
});

describe('POST /api/matches/:id/comments', () => {
  it('409 une fois le match tranché', async () => {
    prismaMock.match.findUnique.mockResolvedValue({ id: 'm1', clubId: 'c1', status: 'CONFIRMED', players: [{ userId: 'u1' }] } as any);
    const res = await request(app).post('/api/matches/m1/comments')
      .set('Authorization', `Bearer ${token()}`).send({ body: 'salut' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('MATCH_NOT_PENDING');
  });
});

describe('POST /api/matches/:id/remind', () => {
  const pending = {
    status: 'PENDING',
    players: [
      { userId: 'u1', confirmation: 'CONFIRMED' },
      { userId: 'u2', confirmation: 'PENDING' },
      { userId: 'u3', confirmation: 'CONFIRMED' },
      { userId: 'u4', confirmation: 'PENDING' },
    ],
  };
  beforeEach(() => assertRateLimitMock.mockReset().mockResolvedValue(undefined));

  it('401 sans token', async () => {
    const res = await request(app).post('/api/matches/m1/remind');
    expect(res.status).toBe(401);
  });

  it('200 { reminded } pour un joueur du match', async () => {
    prismaMock.match.findUnique.mockResolvedValue(pending as any);
    const res = await request(app).post('/api/matches/m1/remind').set('Authorization', `Bearer ${token('u1')}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ reminded: 2 });
  });

  it('403 si non-joueur', async () => {
    prismaMock.match.findUnique.mockResolvedValue(pending as any);
    const res = await request(app).post('/api/matches/m1/remind').set('Authorization', `Bearer ${token('intrus')}`);
    expect(res.status).toBe(403);
  });

  it('409 si match non PENDING', async () => {
    prismaMock.match.findUnique.mockResolvedValue({ ...pending, status: 'CONFIRMED' } as any);
    const res = await request(app).post('/api/matches/m1/remind').set('Authorization', `Bearer ${token('u1')}`);
    expect(res.status).toBe(409);
  });

  it('429 si rate-limited', async () => {
    prismaMock.match.findUnique.mockResolvedValue(pending as any);
    assertRateLimitMock.mockRejectedValue(new Error('RATE_LIMITED'));
    const res = await request(app).post('/api/matches/m1/remind').set('Authorization', `Bearer ${token('u1')}`);
    expect(res.status).toBe(429);
  });
});

describe('POST /api/matches/:id/correct', () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: 'm1', clubId: 'c1', status: 'PENDING', disputedAt: null,
    createdAt: new Date('2026-08-12T08:00:00Z'),
    confirmDeadline: new Date('2026-08-13T08:00:00Z'),
    players: [{ userId: 'u1' }, { userId: 'u2' }, { userId: 'u3' }, { userId: 'u4' }],
    ...over,
  });

  const monteTx = (r: Record<string, unknown>) => {
    const tx = {
      match: { findUnique: jest.fn().mockResolvedValue(r), update: jest.fn().mockResolvedValue({}) },
      matchPlayer: { updateMany: jest.fn().mockResolvedValue({}), update: jest.fn().mockResolvedValue({}) },
    };
    (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(tx));
    prismaMock.matchComment.create.mockResolvedValue({} as any);
    return tx;
  };

  it('401 sans token', async () => {
    const res = await request(app).post('/api/matches/m1/correct').send({ sets: [[6, 4], [6, 3]] });
    expect(res.status).toBe(401);
  });

  it('200 pour un joueur du match', async () => {
    monteTx(row());
    const res = await request(app).post('/api/matches/m1/correct')
      .set('Authorization', `Bearer ${token()}`).send({ sets: [[6, 4], [6, 3]] });
    expect(res.status).toBe(200);
  });

  it('400 sur un score invalide (une seule manche)', async () => {
    monteTx(row());
    const res = await request(app).post('/api/matches/m1/correct')
      .set('Authorization', `Bearer ${token()}`).send({ sets: [[6, 4]] });
    expect(res.status).toBe(400);
  });

  it('409 sur un match déjà tranché', async () => {
    monteTx(row({ status: 'CONFIRMED' }));
    const res = await request(app).post('/api/matches/m1/correct')
      .set('Authorization', `Bearer ${token()}`).send({ sets: [[6, 4], [6, 3]] });
    expect(res.status).toBe(409);
  });

  it('403 pour quelqu un qui n est pas dans le match', async () => {
    monteTx(row());
    const res = await request(app).post('/api/matches/m1/correct')
      .set('Authorization', `Bearer ${token('zz')}`).send({ sets: [[6, 4], [6, 3]] });
    expect(res.status).toBe(403);
  });
});
