import express from 'express';
import request from 'supertest';
import { csrfOrigin } from '../csrfOrigin';

const OLD_ENV = { ...process.env };
beforeEach(() => { process.env.FRONTEND_ROOT_DOMAINS = 'palova.fr,palova.app'; });
afterEach(() => { process.env = { ...OLD_ENV }; });

const app = express();
app.use(csrfOrigin);
app.all('/t', (_req, res) => { res.json({ ok: true }); });

describe('csrfOrigin', () => {
  it('laisse passer une lecture, même avec cookie et origine étrangère', async () => {
    const res = await request(app).get('/t').set('Cookie', 'pv_session=x').set('Origin', 'https://evil.com');
    expect(res.status).toBe(200);
  });
  it('refuse une écriture par cookie depuis une origine étrangère', async () => {
    const res = await request(app).post('/t').set('Cookie', 'pv_session=x').set('Origin', 'https://evil.com');
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: 'CSRF_ORIGIN' });
  });
  it('refuse une écriture par cookie sans Origin ni Referer', async () => {
    const res = await request(app).post('/t').set('Cookie', 'pv_session=x');
    expect(res.status).toBe(403);
  });
  it('accepte une écriture par cookie depuis un sous-domaine club', async () => {
    const res = await request(app).delete('/t').set('Cookie', 'pv_session=x').set('Origin', 'https://demo.palova.app');
    expect(res.status).toBe(200);
  });
  it('se replie sur le Referer', async () => {
    const res = await request(app).post('/t').set('Cookie', 'pv_session=x').set('Referer', 'https://palova.fr/admin');
    expect(res.status).toBe(200);
  });
  it('Bearer : jamais concerné (un autre site ne peut pas le poser)', async () => {
    const res = await request(app).post('/t').set('Authorization', 'Bearer x').set('Cookie', 'pv_session=x').set('Origin', 'https://evil.com');
    expect(res.status).toBe(200);
  });
  it('sans cookie de session : rien à protéger (webhooks, désinscription, connexion)', async () => {
    const res = await request(app).post('/t').set('Origin', 'https://hooks.stripe.com');
    expect(res.status).toBe(200);
  });
  it('un hôte qui se contente de FINIR par la racine est refusé', async () => {
    const res = await request(app).post('/t').set('Cookie', 'pv_session=x').set('Origin', 'https://evilpalova.fr');
    expect(res.status).toBe(403);
  });
});
