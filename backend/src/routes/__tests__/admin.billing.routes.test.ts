import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../app';

// L'abonnement club Palova a été supprimé le 2026-11-28 (Palova gratuit pour les clubs) : ses
// routes ne doivent plus exister — ni côté club, ni le webhook de facturation.

if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET manquant');
const auth = { Authorization: `Bearer ${jwt.sign({ id: 'u1', email: 'owner@x.fr' }, process.env.JWT_SECRET!)}` };
const BASE = '/api/clubs/club-demo/admin/billing';

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.clubMember.findUnique.mockResolvedValue({ userId: 'u1', clubId: 'club-demo', role: 'OWNER' } as any);
});

describe('abonnement club supprimé', () => {
  it.each([
    ['get', BASE],
    ['post', `${BASE}/checkout`],
    ['post', `${BASE}/portal`],
  ])('%s %s → 404', async (method, url) => {
    const res = await (request(app) as any)[method](url).set(auth).send({ interval: 'month', returnUrl: 'https://x.fr' });
    expect(res.status).toBe(404);
  });

  it('webhook /api/billing/webhooks → 404', async () => {
    expect((await request(app).post('/api/billing/webhooks').send({})).status).toBe(404);
  });
});
