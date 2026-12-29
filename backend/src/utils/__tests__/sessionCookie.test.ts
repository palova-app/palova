import express from 'express';
import request from 'supertest';
import {
  cookieNames, readCookie, issueSession, clearSessionCookies, setRestoreCookie, clearRestoreCookie,
} from '../sessionCookie';

const OLD_ENV = { ...process.env };
afterEach(() => { process.env = { ...OLD_ENV }; });

function appWith(handler: express.RequestHandler) {
  const app = express();
  app.set('trust proxy', 1);
  app.get('/t', handler);
  return app;
}
const setCookies = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]) ?? [];

describe('cookieNames', () => {
  it('nus en prod, suffixés en préprod', () => {
    process.env.FRONTEND_ROOT_DOMAINS = 'palova.fr,palova.app';
    expect(cookieNames().session).toBe('pv_session');
    process.env.FRONTEND_ROOT_DOMAINS = 'preprod.palova.fr';
    expect(cookieNames()).toEqual({
      session: 'pv_session_preprod', hint: 'pv_auth_preprod', restore: 'pv_restore_preprod',
      legacyToken: 'token_preprod', clubId: 'clubId_preprod',
    });
  });
});

describe('readCookie', () => {
  it('trouve un cookie parmi plusieurs, décode la valeur', () => {
    const req = { headers: { cookie: 'a=1; pv_session=abc%2Edef; b=2' } } as any;
    expect(readCookie(req, 'pv_session')).toBe('abc.def');
    expect(readCookie(req, 'absent')).toBeNull();
  });
  it('sans en-tête cookie', () => {
    expect(readCookie({ headers: {} } as any, 'pv_session')).toBeNull();
  });
  it('ne confond pas un nom qui en contient un autre', () => {
    const req = { headers: { cookie: 'xpv_session=no; pv_session_preprod=no2' } } as any;
    expect(readCookie(req, 'pv_session')).toBeNull();
  });
});

describe('issueSession', () => {
  it('pose pv_session HttpOnly + pv_auth lisible, sur la racine de l\'hôte, Secure en HTTPS', async () => {
    process.env.FRONTEND_ROOT_DOMAINS = 'palova.fr,palova.app';
    const app = appWith((req, res) => { issueSession(req, res, 'jwt.x.y'); res.json({}); });
    const res = await request(app).get('/t')
      .set('X-Forwarded-Host', 'demo.palova.app').set('X-Forwarded-Proto', 'https');
    const session = setCookies(res).find((c) => c.startsWith('pv_session='))!;
    const hint = setCookies(res).find((c) => c.startsWith('pv_auth='))!;
    expect(session).toMatch(/^pv_session=jwt\.x\.y;/);
    expect(session).toMatch(/HttpOnly/);
    expect(session).toMatch(/Domain=\.palova\.app/);
    expect(session).toMatch(/Secure/);
    expect(session).toMatch(/SameSite=Lax/);
    expect(session).toMatch(/Max-Age=604800/);
    expect(hint).not.toMatch(/HttpOnly/);
    expect(hint).toMatch(/^pv_auth=1;/);
  });
  it('hôte-only et sans Secure sur localhost en HTTP', async () => {
    delete process.env.FRONTEND_ROOT_DOMAINS; delete process.env.FRONTEND_ROOT_DOMAIN;
    const app = appWith((req, res) => { issueSession(req, res, 'jwt'); res.json({}); });
    const res = await request(app).get('/t').set('Host', 'demo.localhost:3000');
    const session = setCookies(res).find((c) => c.startsWith('pv_session='))!;
    expect(session).not.toMatch(/Domain=/);
    expect(session).not.toMatch(/Secure/);
  });
  it('hôte inconnu : hôte-only, jamais le domaine d\'un autre', async () => {
    process.env.FRONTEND_ROOT_DOMAINS = 'palova.fr';
    const app = appWith((req, res) => { issueSession(req, res, 'jwt'); res.json({}); });
    const res = await request(app).get('/t').set('Host', 'evil.com');
    expect(setCookies(res).find((c) => c.startsWith('pv_session='))).not.toMatch(/Domain=/);
  });
});

describe('clearSessionCookies', () => {
  it('efface session, témoin, restauration, ancien token et clubId', async () => {
    process.env.FRONTEND_ROOT_DOMAINS = 'palova.fr';
    const app = appWith((req, res) => { clearSessionCookies(req, res); res.json({}); });
    const res = await request(app).get('/t').set('Host', 'palova.fr');
    const names = setCookies(res).map((c) => c.split('=')[0]);
    expect(names.sort()).toEqual(['clubId', 'pv_auth', 'pv_restore', 'pv_session', 'token']);
    for (const c of setCookies(res)) {
      expect(c).toMatch(/Domain=\.palova\.fr/);
      expect(c).toMatch(/Expires=Thu, 01 Jan 1970/);
    }
  });
});

describe('restauration', () => {
  it('pose puis efface pv_restore, HttpOnly', async () => {
    process.env.FRONTEND_ROOT_DOMAINS = 'palova.fr';
    const set = await request(appWith((req, res) => { setRestoreCookie(req, res, 'real', 60_000); res.json({}); }))
      .get('/t').set('Host', 'palova.fr');
    expect(setCookies(set)[0]).toMatch(/^pv_restore=real;.*HttpOnly/);
    const clear = await request(appWith((req, res) => { clearRestoreCookie(req, res); res.json({}); }))
      .get('/t').set('Host', 'palova.fr');
    expect(setCookies(clear)[0]).toMatch(/^pv_restore=;/);
  });
});
