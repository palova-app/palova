import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';

const stripeMock = {
  products: { retrieve: jest.fn(), create: jest.fn() },
  prices: { list: jest.fn(), create: jest.fn() },
  subscriptions: { retrieve: jest.fn(), update: jest.fn() },
  invoices: { list: jest.fn() },
};
jest.mock('../../db/stripe', () => ({ stripe: stripeMock }));

import app from '../../app';

const SECRET = process.env.JWT_SECRET!;
if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET manquant dans l environnement de test (.env)');
const tokenFor = (id: string) => jwt.sign({ id, email: `${id}@x.fr` }, SECRET, { expiresIn: '1h' });
const superToken = tokenFor('admin');

beforeEach(() => {
  jest.clearAllMocks();
  stripeMock.prices.list.mockResolvedValue({ data: [] });
  stripeMock.products.retrieve.mockResolvedValue({ id: 'palova-club' });
  stripeMock.prices.create.mockImplementation(async (p: any) => ({ id: `price_${p.lookup_key}`, lookup_key: p.lookup_key }));
});

describe('GET /api/platform/stats/usage', () => {
  it('200 croissance + activité', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as any);
    prismaMock.club.findMany.mockResolvedValueOnce([] as any).mockResolvedValueOnce([] as any);
    prismaMock.user.findMany.mockResolvedValue([] as any);
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    const res = await request(app).get('/api/platform/stats/usage').set('Authorization', `Bearer ${superToken}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('months');
    expect(res.body.growth).toHaveProperty('reservations');
  });
});

describe('GET /api/platform/clubs/:id', () => {
  it('404 si le club n existe pas', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as any);
    prismaMock.club.findUnique.mockResolvedValue(null as any);
    const res = await request(app).get('/api/platform/clubs/absent').set('Authorization', `Bearer ${superToken}`);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('CLUB_NOT_FOUND');
  });

  it('200 renvoie la fiche détaillée', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as any);
    prismaMock.club.findUnique.mockResolvedValue({
      id: 'club-1', slug: 'arena', name: 'Arena', city: 'Paris', address: '', timezone: 'Europe/Paris',
      status: 'ACTIVE', createdAt: new Date('2026-01-01'), billingExempt: false,
      activeMemberCount: 10, activeMemberCountAt: null, members: [], slugAliases: [],
      platformSubscription: null,
      _count: { clubMemberships: 0, resources: 0, tournaments: 0, clubEvents: 0 },
    } as any);
    prismaMock.clubMemberSnapshot.findMany.mockResolvedValue([] as any);
    prismaMock.platformInvoice.findMany.mockResolvedValue([] as any);
    prismaMock.reservation.findMany.mockResolvedValue([] as any);
    prismaMock.reservation.count.mockResolvedValue(0 as any);
    prismaMock.reservation.findFirst.mockResolvedValue(null as any);
    const res = await request(app).get('/api/platform/clubs/club-1').set('Authorization', `Bearer ${superToken}`);
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Arena');
    expect(res.body.activity.reservationsByMonth).toHaveLength(12);
  });
});

// Abonnement club supprimé le 2026-11-28 : les routes super-admin de facturation n'existent plus.
describe('routes de facturation super-admin retirées', () => {
  it.each([
    ['get', '/api/platform/billing/overview'],
    ['post', '/api/platform/billing/sync-invoices'],
    ['post', '/api/platform/clubs/c1/billing/tier'],
    ['post', '/api/platform/clubs/c1/billing/cancel'],
    ['patch', '/api/platform/clubs/c1/billing-exempt'],
  ])('%s %s → 404', async (method, url) => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as any);
    const res = await (request(app) as any)[method](url).set('Authorization', 'Bearer ' + superToken).send({});
    expect(res.status).toBe(404);
  });
});
