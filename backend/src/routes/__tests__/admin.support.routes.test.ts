import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import '../../__mocks__/redis'; // cache auth (merge perfs 2026-07-18) — inoffensif si inutile
import request from 'supertest';
import jwt from 'jsonwebtoken';

const assertRateLimitMock = jest.fn().mockResolvedValue(undefined);
jest.mock('../../services/infra/rateLimit', () => ({ assertRateLimit: (...a: unknown[]) => assertRateLimitMock(...a) }));
jest.mock('../../email/mailer', () => ({ sendMail: jest.fn().mockResolvedValue(undefined) }));

const mockSaveSupportAttachments = jest.fn();
jest.mock('../../services/platform/supportAttachment', () => ({
  ...jest.requireActual('../../services/platform/supportAttachment'),
  saveSupportAttachments: (...a: unknown[]) => mockSaveSupportAttachments(...a),
}));

import app from '../../app';

const SECRET = process.env.JWT_SECRET!;
if (!SECRET) throw new Error('JWT_SECRET manquant');
const token = jwt.sign({ id: 'user-1', email: 'jean@x.fr' }, SECRET, { expiresIn: '1h' });
const url = '/api/clubs/club-demo/admin/support/tickets';
const BODY = { category: 'BUG', subject: 'Planning cassé', description: 'Le planning ne charge plus sur mobile.' };

const fetchMock = jest.fn();
global.fetch = fetchMock as unknown as typeof fetch;

const asMember = (role = 'STAFF') => prismaMock.clubMember.findUnique.mockResolvedValue({ role } as any);

beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({ number: 42 }) });
  assertRateLimitMock.mockClear().mockResolvedValue(undefined);
  mockSaveSupportAttachments.mockReset().mockResolvedValue([]);
  process.env.GITHUB_SUPPORT_TOKEN = 'ghp_test';
  process.env.GITHUB_SUPPORT_REPO = 'votre-compte/palova-support';
  prismaMock.club.findUnique.mockResolvedValue({ name: 'Padel Arena Paris', slug: 'padel-arena-paris' } as any);
  prismaMock.user.findUnique.mockResolvedValue({ deletedAt: null, firstName: 'Jean', lastName: 'Dupont', email: 'jean@x.fr' } as any);
});

afterEach(() => { delete process.env.GITHUB_SUPPORT_TOKEN; delete process.env.GITHUB_SUPPORT_REPO; });

describe('POST /admin/support/tickets', () => {
  it('201 pour un STAFF, renvoie le numéro, applique le rate limit', async () => {
    asMember('STAFF');
    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`).send(BODY);
    expect(res.status).toBe(201);
    expect(res.body.number).toBe(42);
    expect(assertRateLimitMock).toHaveBeenCalledWith('support', 'user-1', 5, 3600);
  });

  it('403 si non membre du club', async () => {
    prismaMock.clubMember.findUnique.mockResolvedValue(null as any);
    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`).send(BODY);
    expect(res.status).toBe(403);
  });

  it('400 sur catégorie inconnue', async () => {
    asMember('STAFF');
    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`).send({ ...BODY, category: 'NOPE' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
  });

  it('429 quand le rate limit lève', async () => {
    asMember('STAFF');
    assertRateLimitMock.mockRejectedValue(new Error('RATE_LIMITED'));
    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`).send(BODY);
    expect(res.status).toBe(429);
    expect(res.body.error).toBe('RATE_LIMITED');
    expect(fetchMock).not.toHaveBeenCalled(); // rate-limited AVANT tout travail couteux (GitHub)
    expect(mockSaveSupportAttachments).not.toHaveBeenCalled(); // ⚠️ rate-limited AVANT multer aussi
  });

  describe('pièces jointes', () => {
    it('transmet les pièces jointes réencodées à createTicket', async () => {
      asMember('STAFF');
      mockSaveSupportAttachments.mockResolvedValue([{ url: 'https://x/a.png?t=y', kind: 'image', label: 'a.png' }]);

      const res = await request(app).post(url).set('Authorization', `Bearer ${token}`)
        .field('category', BODY.category).field('subject', BODY.subject).field('description', BODY.description)
        .attach('files', Buffer.from('fake'), { filename: 'a.png', contentType: 'image/png' });

      expect(res.status).toBe(201);
      expect(mockSaveSupportAttachments).toHaveBeenCalledWith([expect.objectContaining({ originalname: 'a.png' })]);
      const ghBody = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(ghBody.body).toContain('![a.png](https://x/a.png?t=y)');
    });

    it('4 fichiers → 400 TOO_MANY_ATTACHMENTS', async () => {
      asMember('STAFF');
      let r = request(app).post(url).set('Authorization', `Bearer ${token}`)
        .field('category', BODY.category).field('subject', BODY.subject).field('description', BODY.description);
      for (let i = 0; i < 4; i++) r = r.attach('files', Buffer.from('x'), { filename: `f${i}.png`, contentType: 'image/png' });
      const res = await r;
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('TOO_MANY_ATTACHMENTS');
    });

    it('type rejeté → 400 ATTACHMENT_TYPE_REJECTED', async () => {
      asMember('STAFF');
      mockSaveSupportAttachments.mockRejectedValue(new Error('ATTACHMENT_TYPE_REJECTED'));
      const res = await request(app).post(url).set('Authorization', `Bearer ${token}`)
        .field('category', BODY.category).field('subject', BODY.subject).field('description', BODY.description)
        .attach('files', Buffer.from('x'), { filename: 'a.txt', contentType: 'text/plain' });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('ATTACHMENT_TYPE_REJECTED');
    });
  });
});
