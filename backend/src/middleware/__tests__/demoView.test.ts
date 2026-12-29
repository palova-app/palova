import '../../__mocks__/redis';
import { prismaMock } from '../../__mocks__/prisma';
import express from 'express';
import request from 'supertest';

jest.mock('../authCache', () => ({
  ...jest.requireActual('../authCache'),
  getAuthIdentity: jest.fn().mockResolvedValue({ deleted: false, tokenVersion: 0 }),
}));

import { authMiddleware, optionalAuth, verifyStreamToken } from '../auth';
import { maskRealPeople } from '../demoView';
import { signDemoViewToken, signToken } from '../../utils/token';

const owner = { id: 'g1', email: 'gerant.demo@demo.palova.fr', tokenVersion: 0 };
const visit = signDemoViewToken(owner, 'club-1');
const full = signToken(owner);
const REAL = { id: 'r1', email: 'jeanne@exemple.fr', phone: '0639980001', firstName: 'Jeanne', lastName: 'Vraie' };

const wrote = jest.fn();
const app = express();
app.use(express.json());
app.all('/ecrit', authMiddleware, (_q, r) => { wrote(); r.json({ ok: true }); });
app.all('/public', optionalAuth, (_q, r) => { wrote(); r.json({ ok: true }); });
app.get('/membres', authMiddleware, (_q, r) => { r.json([
  { userId: 'r1', firstName: 'Jeanne', lastName: 'Vraie', email: REAL.email, phone: REAL.phone },
  { userId: 'd1', firstName: 'Lucas', lastName: 'Martin', email: 'lucas@demo.palova.fr', phone: '0600000000' },
]); });
app.get('/csv', authMiddleware, (_q, r) => { r.setHeader('Content-Type', 'text/csv'); r.setHeader('Content-Disposition', 'attachment'); r.send('Vraie;Jeanne'); });
app.get('/pdf', authMiddleware, (_q, r) => { r.send(Buffer.from('%PDF')); });
app.get('/image', authMiddleware, (_q, r) => { r.sendFile(__filename); });
app.get('/stripe/login-link', authMiddleware, (_q, r) => { wrote(); r.json({ url: 'x' }); });
const as = (t: string) => ({ Authorization: `Bearer ${t}` });

beforeEach(() => { wrote.mockClear(); prismaMock.user.findMany.mockResolvedValue([REAL] as never); });

describe('visite de la démo : lecture seule', () => {
  it.each(['post', 'put', 'patch', 'delete'] as const)('refuse %s, connexion exigée ou facultative', async (m) => {
    for (const path of ['/ecrit', '/public']) {
      const res = await request(app)[m](path).set(as(visit)).send({});
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('DEMO_READ_ONLY');
    }
    expect(wrote).not.toHaveBeenCalled();
  });

  it('la session gérant ordinaire garde tous ses droits', async () => {
    expect((await request(app).post('/ecrit').set(as(full)).send({})).status).toBe(200);
    expect((await request(app).get('/membres').set(as(full))).body[0].email).toBe(REAL.email);
  });

  it('masque les vraies personnes, pas le décor', async () => {
    const res = await request(app).get('/membres').set(as(visit));
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(/jeanne|vraie|0639980001/i);
    expect(res.body[1]).toMatchObject({ firstName: 'Lucas', lastName: 'Martin', email: 'lucas@demo.palova.fr', phone: '0600000000' });
  });

  it.each(['/csv', '/pdf', '/image', '/stripe/login-link'])('ne laisse pas sortir %s', async (path) => {
    const res = await request(app).get(path).set(as(visit));
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('DEMO_READ_ONLY');
    expect(wrote).not.toHaveBeenCalled();
  });

  it('n’ouvre ni flux ni image privée', async () => {
    expect(await verifyStreamToken(visit)).toBeNull();
    expect(await verifyStreamToken(full)).toBe('g1');
  });
});

describe('maskRealPeople', () => {
  it('reconnaît la personne sans identifiant, dans un texte, et toute adresse étrangère au décor', () => {
    const out = JSON.stringify(maskRealPeople({
      user: { firstName: 'Jeanne', lastName: 'Vraie', avatarUrl: '/a.png' },
      note: 'Rappeler Jeanne Vraie au 0639980001 ou inconnu@ailleurs.fr', holder: { id: 'r1', name: 'Jeanne V.' },
      contact: 'contact@palova.fr', at: new Date(0),
    }, [REAL]));
    expect(out).not.toMatch(/jeanne|vraie|0639980001|ailleurs|a\.png/i);
    expect(out).toContain('contact@palova.fr');
    expect(out).toContain('1970-01-01T00:00:00.000Z');
  });
  it('sans vraie personne, rend le contenu tel quel', () => {
    expect(maskRealPeople({ a: [1, null, 'x'], b: true }, [])).toEqual({ a: [1, null, 'x'], b: true });
  });
});
