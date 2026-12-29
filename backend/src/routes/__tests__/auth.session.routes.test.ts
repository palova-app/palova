import '../../__mocks__/prisma';
import '../../__mocks__/redis';
import request from 'supertest';
import jwt from 'jsonwebtoken';

jest.mock('../../middleware/authCache', () => ({
  ...jest.requireActual('../../middleware/authCache'),
  getAuthIdentity: jest.fn().mockResolvedValue({ deleted: false, tokenVersion: 0 }),
}));
const mockIsActive = jest.fn().mockResolvedValue({ id: 's1' });
jest.mock('../../services/platform/impersonation.service', () => ({
  ImpersonationService: jest.fn().mockImplementation(() => ({
    isActive: mockIsActive, logAction: jest.fn().mockResolvedValue(undefined),
  })),
}));

import app from '../../app';

// Racines lues À L'APPEL (rootDomains) : on fixe le dev (localhost), pour que la garde
// anti-requêtes forcées accepte l'origine localhost et que les noms restent nus.
const OLD_ENV = { ...process.env };
beforeEach(() => { delete process.env.FRONTEND_ROOT_DOMAINS; process.env.FRONTEND_ROOT_DOMAIN = 'localhost'; });
afterAll(() => { process.env = OLD_ENV; });

const SECRET = process.env.JWT_SECRET!;
const plain = () => jwt.sign({ id: 'u1', email: 'u@x.fr', tokenVersion: 0 }, SECRET, { expiresIn: '1h' });
const borrowed = () => jwt.sign(
  { id: 'u2', email: 't@x.fr', tokenVersion: 0, impersonation: { sessionId: 's1', targetName: 'Léa M.', clubSlug: 'demo' } },
  SECRET, { expiresIn: '30m' },
);
const setCookies = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]) ?? [];
const ORIGIN = 'http://localhost:3000';

describe('POST /api/auth/logout', () => {
  it('efface les cookies, même sans session', async () => {
    const res = await request(app).post('/api/auth/logout').set('Origin', ORIGIN);
    expect(res.status).toBe(200);
    expect(setCookies(res).map((c) => c.split('=')[0]).sort()).toEqual(['clubId', 'pv_auth', 'pv_restore', 'pv_session', 'token']);
  });
  it('refusée depuis un autre site quand une session est portée par cookie', async () => {
    const res = await request(app).post('/api/auth/logout').set('Origin', 'https://evil.com').set('Cookie', `pv_session=${plain()}`);
    expect(res.status).toBe(403);
  });
});

describe('GET /api/auth/session', () => {
  it('401 sans session', async () => {
    expect((await request(app).get('/api/auth/session')).status).toBe(401);
  });
  it('session ordinaire : pas d\'emprunt', async () => {
    const res = await request(app).get('/api/auth/session').set('Cookie', `pv_session=${plain()}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ userId: 'u1', impersonation: null });
  });
  it('emprunt : nom, club et échéance', async () => {
    const res = await request(app).get('/api/auth/session').set('Cookie', `pv_session=${borrowed()}`);
    expect(res.body.userId).toBe('u2');
    expect(res.body.impersonation).toMatchObject({ sessionId: 's1', targetName: 'Léa M.', clubSlug: 'demo' });
    expect(typeof res.body.impersonation.exp).toBe('number');
  });
});

describe('POST /api/auth/restore', () => {
  it('remet la session super-admin et efface pv_restore', async () => {
    const real = plain();
    const res = await request(app).post('/api/auth/restore')
      .set('Origin', ORIGIN)
      .set('Cookie', `pv_session=${borrowed()}; pv_restore=${real}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ restored: true });
    const cookies = setCookies(res);
    expect(cookies.find((c) => c.startsWith('pv_session='))).toContain(real);
    expect(cookies.find((c) => c.startsWith('pv_restore='))).toMatch(/^pv_restore=;/);
  });
  it('sans pv_restore valide : déconnexion complète', async () => {
    const res = await request(app).post('/api/auth/restore').set('Origin', ORIGIN)
      .set('Cookie', `pv_session=${borrowed()}; pv_restore=pourri`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ restored: false });
    expect(setCookies(res).find((c) => c.startsWith('pv_session='))).toMatch(/^pv_session=;/);
  });
});

describe('pont de session (dev)', () => {
  it('un code s\'échange UNE fois contre le cookie', async () => {
    const token = plain();
    const codeRes = await request(app).post('/api/auth/bridge-code')
      .set('Origin', ORIGIN).set('Cookie', `pv_session=${token}`);
    expect(codeRes.status).toBe(200);
    const code = codeRes.body.code;
    expect(typeof code).toBe('string');
    const first = await request(app).post('/api/auth/bridge').send({ code });
    expect(first.status).toBe(200);
    expect(setCookies(first).find((c) => c.startsWith('pv_session='))).toContain(token);
    const second = await request(app).post('/api/auth/bridge').send({ code });
    expect(second.status).toBe(400);
  });
  it('code inconnu refusé', async () => {
    expect((await request(app).post('/api/auth/bridge').send({ code: 'nope' })).status).toBe(400);
  });
});

// Verrou d'invitation du site (frontend/proxy.ts) : le super-admin connecté passe sans code.
describe('GET /api/auth/superadmin', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { prismaMock } = require('../../__mocks__/prisma');
  it('204 pour un super-admin', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true });
    const res = await request(app).get('/api/auth/superadmin').set('Authorization', `Bearer ${plain()}`);
    expect(res.status).toBe(204);
  });
  it('403 pour un compte ordinaire', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: false });
    const res = await request(app).get('/api/auth/superadmin').set('Authorization', `Bearer ${plain()}`);
    expect(res.status).toBe(403);
  });
  it('401 sans session', async () => {
    const res = await request(app).get('/api/auth/superadmin');
    expect(res.status).toBe(401);
  });
});
