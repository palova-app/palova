import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../app';

const SECRET = process.env.JWT_SECRET!;
if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET manquant');
const token = () => jwt.sign({ id: 'staff-1', email: 's@x.fr' }, SECRET, { expiresIn: '1h' });
const auth = { Authorization: `Bearer ${token()}` };
const base = '/api/clubs/club-demo/admin';

// clubMember.findUnique sert au middleware requireClubMember('STAFF') (rôle de l'ACTEUR).
const memberRoles = (roles: Record<string, 'OWNER' | 'ADMIN' | 'STAFF'>) =>
  prismaMock.clubMember.findUnique.mockImplementation(((args: any) => {
    const userId = args?.where?.userId_clubId?.userId as string;
    const role = roles[userId];
    return Promise.resolve(role ? { userId, clubId: 'club-demo', role } : null);
  }) as any);

beforeEach(() => {
  jest.clearAllMocks();
  memberRoles({ 'staff-1': 'OWNER' });
  prismaMock.$transaction.mockImplementation(async (fn: any) => fn(prismaMock));
  prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as any);
});

it('GET /subscriptions/overview → 200 (kpis/plans/subscribers)', async () => {
  prismaMock.subscription.findMany.mockResolvedValue([] as any);
  prismaMock.subscriptionPlan.findMany.mockResolvedValue([] as any);
  const res = await request(app).get(`${base}/subscriptions/overview`).set(auth);
  expect(res.status).toBe(200);
  expect(res.body).toHaveProperty('kpis');
  expect(res.body).toHaveProperty('subscribers');
});

it('401 sans token', async () => {
  const res = await request(app).get(`${base}/subscriptions/overview`);
  expect(res.status).toBe(401);
});

it('POST /subscriptions/:id/renew → 200', async () => {
  prismaMock.subscription.findUnique.mockResolvedValue({ id: 's1', clubId: 'club-demo', status: 'ACTIVE', expiresAt: new Date(), periodPriceSnapshot: '39.00', plan: { name: 'X', periodMonths: 1 } } as any);
  prismaMock.subscription.update.mockResolvedValue({ id: 's1' } as any);
  prismaMock.payment.create.mockResolvedValue({ id: 'p' } as any);
  const res = await request(app).post(`${base}/subscriptions/s1/renew`).set(auth).send({ method: 'CARD' });
  expect(res.status).toBe(200);
});

it('POST /subscriptions/:id/renew sur CANCELLED → 409', async () => {
  prismaMock.subscription.findUnique.mockResolvedValue({ id: 's1', clubId: 'club-demo', status: 'CANCELLED', plan: { name: 'X', periodMonths: 1 } } as any);
  const res = await request(app).post(`${base}/subscriptions/s1/renew`).set(auth).send({});
  expect(res.status).toBe(409);
  expect(res.body.error).toBe('SUBSCRIPTION_NOT_RENEWABLE');
});

it('POST /subscriptions/:id/change → 200 (résilie + revend)', async () => {
  prismaMock.subscription.findUnique.mockResolvedValue({ id: 's1', clubId: 'club-demo', userId: 'u1' } as any);
  prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
    id: 'p2', clubId: 'club-demo', isActive: true, name: 'Padel illimité', periodPrice: '39.00',
    periodMonths: 1, commitmentMonths: 0, billingMode: 'ONE_OFF', sportKeys: ['padel'], offPeakOnly: false, benefit: 'INCLUDED', discountPercent: null, dailyCap: null, weeklyCap: null,
  } as any);
  prismaMock.clubMembership.findUnique.mockResolvedValue({ id: 'm1' } as any);
  prismaMock.subscription.update.mockResolvedValue({ id: 's1', status: 'CANCELLED' } as any);
  prismaMock.subscription.create.mockResolvedValue({ id: 's-new', status: 'ACTIVE' } as any);
  prismaMock.payment.create.mockResolvedValue({ id: 'p' } as any);
  const res = await request(app).post(`${base}/subscriptions/s1/change`).set(auth).send({ planId: 'p2', method: 'CARD' });
  expect(res.status).toBe(200);
  expect(res.body.subscription.id).toBe('s-new');
});

// Raccord route → HTTP : sans PLAN_NOT_SELLABLE dans ERROR_STATUS, handleError appelle
// next(err) et la caisse reçoit un 500 opaque au lieu d'un refus explicable.
it('POST /members/:userId/subscriptions sur une offre reconduite → 409, pas 500', async () => {
  prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
    id: 'p1', clubId: 'club-demo', isActive: true, name: 'Abo', periodPrice: 30,
    periodMonths: 1, commitmentMonths: 0, billingMode: 'RECURRING',
    fixedStartAt: null, fixedEndAt: null, saleOpensAt: null, saleClosesAt: null,
    sportKeys: ['padel'], offPeakOnly: false, benefit: 'INCLUDED', discountPercent: null,
    dailyCap: null, weeklyCap: null,
  } as any);
  const res = await request(app).post(`${base}/members/u1/subscriptions`).set(auth).send({ planId: 'p1', method: 'CASH' });
  expect(res.status).toBe(409);
  expect(res.body.error).toBe('PLAN_NOT_SELLABLE');
});

// Raccord route → base : un champ peut se perdre entre le corps de la requête et le
// service (routes qui recomposent `req.body`) avec des tests verts des deux côtés.
it('PATCH /subscription-plans/:id transmet les 7 nouveaux champs jusqu’à Prisma', async () => {
  prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
    id: 'p1', clubId: 'club-demo', name: 'Abo', sportKeys: ['padel'],
    periodPrice: { toString: () => '69' }, periodMonths: 12, commitmentMonths: 0,
    billingMode: 'ONE_OFF', benefit: 'INCLUDED', discountPercent: null,
    dailyCap: null, weeklyCap: null, imageUrl: null,
    fixedStartAt: null, fixedEndAt: null, saleOpensAt: null, saleClosesAt: null,
  } as any);
  prismaMock.sport.findMany.mockResolvedValue([{ key: 'padel' }] as any);
  prismaMock.subscriptionPlan.update.mockResolvedValue({ id: 'p1' } as any);

  const res = await request(app).patch(`${base}/subscription-plans/p1`).set(auth).send({
    billingMode: 'RECURRING', periodPrice: 30, periodMonths: 1, commitmentMonths: 12,
    fixedStartAt: '2026-09-01T00:00:00.000Z', fixedEndAt: '2027-07-01T00:00:00.000Z',
    saleOpensAt: '2026-06-01T00:00:00.000Z', saleClosesAt: '2026-10-31T00:00:00.000Z',
  });

  expect(res.status).toBe(200);
  expect(prismaMock.subscriptionPlan.update).toHaveBeenCalledWith(expect.objectContaining({
    where: { id: 'p1' },
    data: expect.objectContaining({
      billingMode: 'RECURRING', periodMonths: 1, commitmentMonths: 12,
      fixedStartAt: new Date('2026-09-01T00:00:00.000Z'),
      fixedEndAt: new Date('2027-07-01T00:00:00.000Z'),
      saleOpensAt: new Date('2026-06-01T00:00:00.000Z'),
      saleClosesAt: new Date('2026-10-31T00:00:00.000Z'),
    }),
  }));
});

describe('POST /subscriptions/:id/schedule-cancel', () => {
  const ENGAGED = {
    id: 's1', clubId: 'club-demo', userId: 'u1', status: 'ACTIVE', billingMode: 'ONE_OFF',
    stripeSubscriptionId: null, freeExitSince: null,
    commitmentEndsAt: new Date(Date.now() + 200 * 86_400_000),
    expiresAt: new Date(Date.now() + 30 * 86_400_000),
  };
  const cancelAt = new Date(Date.now() + 10 * 86_400_000).toISOString();

  // Raccord route → HTTP : sans COMMITMENT_NOT_ENDED dans ERROR_STATUS, handleError appelle
  // next(err) et l'écran reçoit un 500 opaque au lieu d'un refus qu'il peut expliquer.
  it('STAFF avant la fin d’engagement → 409 COMMITMENT_NOT_ENDED, pas 500', async () => {
    memberRoles({ 'staff-1': 'STAFF' });
    prismaMock.subscription.findUnique.mockResolvedValue(ENGAGED as any);

    const res = await request(app).post(`${base}/subscriptions/s1/schedule-cancel`).set(auth).send({ cancelAt });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('COMMITMENT_NOT_ENDED');
    expect(prismaMock.subscription.update).not.toHaveBeenCalled();
  });

  it('ADMIN sur le même abonnement → 200, arrêt tracé comme anticipé', async () => {
    memberRoles({ 'staff-1': 'ADMIN' });
    prismaMock.subscription.findUnique.mockResolvedValue(ENGAGED as any);
    prismaMock.subscription.update.mockResolvedValue({ id: 's1' } as any);

    const res = await request(app).post(`${base}/subscriptions/s1/schedule-cancel`).set(auth).send({ cancelAt });

    expect(res.status).toBe(200);
    expect(prismaMock.subscription.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ cancelIsEarly: true, cancelSetByUserId: 'staff-1' }),
    }));
  });

  it('date absente ou illisible → 400', async () => {
    const res = await request(app).post(`${base}/subscriptions/s1/schedule-cancel`).set(auth).send({ cancelAt: 'demain' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
  });
});

it('POST /subscriptions/:id/cancel → 200 CANCELLED', async () => {
  prismaMock.subscription.findUnique.mockResolvedValue({ id: 's1', clubId: 'club-demo' } as any);
  prismaMock.subscription.update.mockResolvedValue({ id: 's1', status: 'CANCELLED' } as any);
  const res = await request(app).post(`${base}/subscriptions/s1/cancel`).set(auth);
  expect(res.status).toBe(200);
  expect(res.body.status).toBe('CANCELLED');
});
