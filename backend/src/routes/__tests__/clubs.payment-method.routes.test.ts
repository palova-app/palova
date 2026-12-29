import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';

const getMyPaymentMethod = jest.fn();
const removeMyPaymentMethod = jest.fn();
jest.mock('../../services/caisse/paymentMethod.service', () => ({
  PaymentMethodService: jest.fn().mockImplementation(() => ({ getMyPaymentMethod, removeMyPaymentMethod })),
}));

const listMyPaymentsBySlug = jest.fn();
jest.mock('../../services/caisse/paymentHistory.service', () => ({
  PaymentHistoryService: jest.fn().mockImplementation(() => ({ listMyPaymentsBySlug })),
}));

const createPaymentMethodSetupIntent = jest.fn();
const attachCardFromSetupIntent = jest.fn();
jest.mock('../../services/caisse/stripe.service', () => ({
  StripeService: jest.fn().mockImplementation(() => ({
    createPaymentMethodSetupIntent, attachCardFromSetupIntent,
  })),
}));

import app from '../../app';
const token = () => jwt.sign({ id: 'u1', email: 't@x.fr' }, process.env.JWT_SECRET!);

beforeEach(() => {
  getMyPaymentMethod.mockReset(); removeMyPaymentMethod.mockReset(); listMyPaymentsBySlug.mockReset();
  createPaymentMethodSetupIntent.mockReset(); attachCardFromSetupIntent.mockReset();
  (prismaMock.club.findUnique as jest.Mock).mockReset();
});

describe('GET /api/clubs/:slug/me/payment-method', () => {
  it('401 sans token', async () => {
    const res = await request(app).get('/api/clubs/demo/me/payment-method');
    expect(res.status).toBe(401);
  });
  it('200 + la carte', async () => {
    getMyPaymentMethod.mockResolvedValue({ brand: 'visa', last4: '4242', expMonth: 4, expYear: 2027 });
    const res = await request(app).get('/api/clubs/demo/me/payment-method').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(res.body.last4).toBe('4242');
    expect(getMyPaymentMethod).toHaveBeenCalledWith('demo', 'u1');
  });
});

describe('DELETE /api/clubs/:slug/me/payment-method', () => {
  it('200 ok:true', async () => {
    removeMyPaymentMethod.mockResolvedValue({ ok: true });
    const res = await request(app).delete('/api/clubs/demo/me/payment-method').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(removeMyPaymentMethod).toHaveBeenCalledWith('demo', 'u1');
  });
});

describe('POST /api/clubs/:slug/me/payment-method/setup-intent', () => {
  it('401 sans token', async () => {
    const res = await request(app).post('/api/clubs/demo/me/payment-method/setup-intent');
    expect(res.status).toBe(401);
  });

  it('404 si le club n’existe pas', async () => {
    prismaMock.club.findUnique.mockResolvedValue(null as any);
    const res = await request(app).post('/api/clubs/demo/me/payment-method/setup-intent')
      .set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('CLUB_NOT_FOUND');
  });

  it('200 + clientSecret et compte connecte', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', stripeAccountId: 'acct_1' } as any);
    createPaymentMethodSetupIntent.mockResolvedValue({ clientSecret: 'seti_secret', customerSessionClientSecret: 'cuss' });
    const res = await request(app).post('/api/clubs/demo/me/payment-method/setup-intent')
      .set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      clientSecret: 'seti_secret', customerSessionClientSecret: 'cuss',
      type: 'setup', stripeAccountId: 'acct_1',
    });
    expect(createPaymentMethodSetupIntent).toHaveBeenCalledWith({ clubId: 'club-1', userId: 'u1' });
  });
});

describe('POST /api/clubs/:slug/me/payment-method/confirm', () => {
  it('400 sans stripeSetupIntentId', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', stripeAccountId: 'acct_1' } as any);
    const res = await request(app).post('/api/clubs/demo/me/payment-method/confirm')
      .set('Authorization', `Bearer ${token()}`).send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(attachCardFromSetupIntent).not.toHaveBeenCalled();
  });

  it('200 ok:true et attache la carte a l’appelant', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', stripeAccountId: 'acct_1' } as any);
    attachCardFromSetupIntent.mockResolvedValue(undefined);
    const res = await request(app).post('/api/clubs/demo/me/payment-method/confirm')
      .set('Authorization', `Bearer ${token()}`).send({ stripeSetupIntentId: 'seti_1' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    // ⚠️ L'utilisateur vient du TOKEN, jamais du corps de la requête.
    expect(attachCardFromSetupIntent).toHaveBeenCalledWith('club-1', 'u1', 'seti_1');
  });
});

describe('GET /api/clubs/:slug/me/payments', () => {
  it('200 + liste', async () => {
    listMyPaymentsBySlug.mockResolvedValue([{ id: 'p1', date: '2026-06-14T12:00:00.000Z', amountCents: 2500, refundedCents: 0, method: 'CARD', status: 'CAPTURED', label: 'Réservation Court 2 · 14/06/2026' }]);
    const res = await request(app).get('/api/clubs/demo/me/payments').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(res.body[0].amountCents).toBe(2500);
    expect(listMyPaymentsBySlug).toHaveBeenCalledWith('demo', 'u1');
  });
});
