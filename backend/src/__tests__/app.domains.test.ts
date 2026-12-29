import { prismaMock } from '../__mocks__/prisma';
import request from 'supertest';
import app from '../app';

// Multi-domaines : app.ts lit FRONTEND_ROOT_DOMAINS à CHAQUE requête (CORS + tls-check),
// il suffit donc que la variable soit posée avant l'exécution des tests.
const OLD = process.env.FRONTEND_ROOT_DOMAINS;
process.env.FRONTEND_ROOT_DOMAINS = 'palova.fr,palova.app';

afterAll(() => {
  if (OLD === undefined) delete process.env.FRONTEND_ROOT_DOMAINS;
  else process.env.FRONTEND_ROOT_DOMAINS = OLD;
});

describe('GET /internal/tls-check (multi-domaines)', () => {
  it.each([
    'palova.fr',
    'demo.palova.fr',
    'api.palova.fr',
    'www.palova.fr',
    'palova.app',
    'demo.palova.app',
    'www.palova.app',
  ])('autorise %s (200)', async (domain) => {
    prismaMock.club.findUnique.mockImplementation((({ where }: any) =>
      Promise.resolve(where.slug === 'demo' ? { id: 'c1' } : null)) as any);
    const res = await request(app).get('/internal/tls-check').query({ domain });
    expect(res.status).toBe(200);
  });

  it('autorise l’ancienne adresse d’un club renommé', async () => {
    prismaMock.club.findUnique.mockResolvedValue(null);
    prismaMock.clubSlugAlias.findUnique.mockResolvedValue({ slug: 'ancien' } as any);
    const res = await request(app).get('/internal/tls-check').query({ domain: 'ancien.palova.fr' });
    expect(res.status).toBe(200);
  });

  it.each(['invente.palova.fr', 'a.demo.palova.fr', 'x_y.palova.app'])('refuse %s, aucun club à cette adresse', async (domain) => {
    prismaMock.club.findUnique.mockResolvedValue(null);
    prismaMock.clubSlugAlias.findUnique.mockResolvedValue(null);
    const res = await request(app).get('/internal/tls-check').query({ domain });
    expect(res.status).toBe(403);
  });

  it('base injoignable : 503, jamais un refus définitif ni un accord', async () => {
    prismaMock.club.findUnique.mockRejectedValue(new Error('db'));
    const res = await request(app).get('/internal/tls-check').query({ domain: 'demo.palova.fr' });
    expect(res.status).toBe(503);
  });

  it.each([
    'evil.com',
    'palova.fr.evil.com',
    '',
  ])('refuse %s (403)', async (domain) => {
    const res = await request(app).get('/internal/tls-check').query({ domain });
    expect(res.status).toBe(403);
  });
});

describe('CORS (multi-domaines)', () => {
  it.each([
    'https://palova.app',
    'https://demo.palova.app',
    'https://palova.fr',
    'https://demo.palova.fr',
  ])('reflète l\'origine autorisée %s', async (origin) => {
    const res = await request(app).get('/health').set('Origin', origin);
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe(origin);
  });

  it('n\'autorise pas une origine tierce', async () => {
    const res = await request(app).get('/health').set('Origin', 'https://evil.com');
    expect(res.status).toBe(200); // la requête passe, mais sans en-tête CORS autorisant l'origine
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
