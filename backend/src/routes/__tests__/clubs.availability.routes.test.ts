import '../../__mocks__/redis';
import { redisMock } from '../../__mocks__/redis';
import request from 'supertest';
import app from '../../app';

// La route de disponibilité est publique et doit passer par la lecture par slug
// mise en cache (getClubAvailabilityBySlug). Seul accès Prisma : le verrou de publication
// (`openSiteOnly`), lui-même mémorisé 10 s en service réel.
jest.mock('../../db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: { findUnique: jest.fn().mockResolvedValue({ deletedAt: null }) },
    club: { findUnique: jest.fn().mockResolvedValue({ id: 'c1', sitePublished: true }) },
  },
}));

let mockBySlug: jest.Mock;

jest.mock('../../services/reservation/availability.service', () => ({
  AvailabilityService: jest.fn().mockImplementation(() => ({
    getClubAvailabilityResponseBySlug: (...a: unknown[]) => mockBySlug(...a),
  })),
}));

describe('routes clubs — GET /api/clubs/:slug/availability', () => {
  beforeEach(() => {
    mockBySlug = jest.fn();
  });

  it('sert la disponibilité via la lecture par slug mise en cache', async () => {
    const payload = [{ resource: { id: 'r1' }, slots: [] }];
    mockBySlug.mockResolvedValue({ json: JSON.stringify(payload), etag: 'W/"abc"' });

    const res = await request(app).get('/api/clubs/padel-arena/availability?date=2026-07-18&duration=60');

    expect(res.status).toBe(200);
    expect(res.body).toEqual(payload);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(mockBySlug).toHaveBeenCalledWith('padel-arena', '2026-07-18', 60, undefined);
  });

  // Le corps est déjà sérialisé dans le cache : l'ETag l'est aussi, sinon Express re-hache
  // 30 Ko de grille à chaque rafraîchissement du rush (mesuré au profil : ~4 % du CPU).
  it('pose l’ETag venu du cache, sans le recalculer', async () => {
    mockBySlug.mockResolvedValue({ json: '[]', etag: 'W/"venu-du-cache"' });

    const res = await request(app).get('/api/clubs/padel-arena/availability?date=2026-07-18&duration=60');

    expect(res.headers.etag).toBe('W/"venu-du-cache"');
  });

  it('répond 304 sans corps quand le client renvoie le même ETag', async () => {
    mockBySlug.mockResolvedValue({ json: '[{"resource":{"id":"r1"}}]', etag: 'W/"inchange"' });

    const res = await request(app)
      .get('/api/clubs/padel-arena/availability?date=2026-07-18&duration=60')
      .set('If-None-Match', 'W/"inchange"');

    expect(res.status).toBe(304);
    expect(res.text).toBeFalsy();
  });

  it('transmet clubSportId quand fourni', async () => {
    mockBySlug.mockResolvedValue({ json: '[]', etag: 'W/"vide"' });

    await request(app).get('/api/clubs/padel-arena/availability?date=2026-07-18&duration=90&clubSportId=cs-1');

    expect(mockBySlug).toHaveBeenCalledWith('padel-arena', '2026-07-18', 90, 'cs-1');
  });

  it('mappe CLUB_NOT_FOUND sur 404', async () => {
    mockBySlug.mockRejectedValue(new Error('CLUB_NOT_FOUND'));

    const res = await request(app).get('/api/clubs/inconnu/availability?date=2026-07-18&duration=60');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'CLUB_NOT_FOUND' });
  });

  it('mappe INVALID_DATE sur 400 (date bien formée mais inexistante)', async () => {
    mockBySlug.mockRejectedValue(new Error('INVALID_DATE'));

    const res = await request(app).get('/api/clubs/padel-arena/availability?date=2026-02-31&duration=60');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'INVALID_DATE' });
  });

  it('refuse une date mal formée sans appeler le service', async () => {
    const res = await request(app).get('/api/clubs/padel-arena/availability?date=18-07-2026&duration=60');

    expect(res.status).toBe(400);
    expect(mockBySlug).not.toHaveBeenCalled();
  });

  it('renvoie 429 RATE_LIMITED quand la limite par IP est dépassée', async () => {
    redisMock.incr.mockResolvedValue(241); // > 240/min

    const res = await request(app).get('/api/clubs/padel-arena/availability?date=2026-07-18&duration=60');

    expect(res.status).toBe(429);
    expect(res.body).toEqual({ error: 'RATE_LIMITED' });
    expect(mockBySlug).not.toHaveBeenCalled();
  });

  it('fail-open : si Redis est indisponible, la lecture n\'est jamais bloquée', async () => {
    redisMock.incr.mockRejectedValue(new Error('Redis down'));
    mockBySlug.mockResolvedValue([]);

    const res = await request(app).get('/api/clubs/padel-arena/availability?date=2026-07-18&duration=60');

    expect(res.status).toBe(200);
  });
});
