import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { prismaMock } from '../../__mocks__/prisma';
import app from '../../app';
import { ensureActiveMembership } from '../../services/club/membership';
import { _setPublishedCacheTtl, isClosedFor } from '../../middleware/closedSite';

const token = jwt.sign({ id: 'u1', email: 'u1@test.fr' }, process.env.JWT_SECRET!);
const closed = { id: 'c1', slug: 'club', status: 'ACTIVE', sitePublished: false };

const BY_SLUG = [
  'availability?date=2027-01-05&duration=90', 'availability/stream', 'announcements', 'resources',
  'presentation', 'offers', 'tournaments', 'events', 'lessons', 'leaderboard', 'open-matches', 'open-matches/m1',
].map((p) => `/api/clubs/club/${p}`);
const BY_ID = [
  '/api/tournaments/x', '/api/tournaments/x/participants', '/api/tournaments/x/draw',
  '/api/events/x', '/api/events/x/participants', '/api/lessons/x', '/api/lessons/x/participants', '/api/resources/x',
];

function closeClub() {
  prismaMock.club.findUnique.mockResolvedValue(closed as any);
  for (const m of ['tournament', 'clubEvent', 'lesson', 'resource'] as const) {
    (prismaMock[m].findUnique as jest.Mock).mockResolvedValue({ club: closed });
  }
}

describe('club non publié : lectures publiques fermées', () => {
  beforeEach(closeClub);

  it.each([...BY_SLUG, ...BY_ID])('404 pour un anonyme : %s', async (url) => {
    const res = await request(app).get(url);
    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/_NOT_FOUND$/);
  });

  it('404 pour un joueur connecté qui n’est pas de l’équipe', async () => {
    prismaMock.clubMember.findUnique.mockResolvedValue(null);
    const res = await request(app).get('/api/clubs/club/announcements').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(404);
  });

  it('l’équipe du club lit son site avant de le publier', async () => {
    prismaMock.clubMember.findUnique.mockResolvedValue({ id: 'm1' } as any);
    prismaMock.announcement.findMany.mockResolvedValue([]);
    const res = await request(app).get('/api/clubs/club/announcements').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
  });
});

describe('club non publié : aucun nouvel engagement', () => {
  beforeEach(closeClub);

  const WRITES = [
    '/api/reservations/hold', '/api/tournaments/x/register', '/api/events/x/register', '/api/lessons/x/enrollment',
    ...['join', 'open-matches/m1/join', 'offers/plans/p/intent', 'offers/plans/p/setup', 'offers/plans/p/subscribe',
      'offers/packages/p/intent', 'offers/plans/p/pre-register', 'offers/packages/p/pre-register',
      'match-alerts', 'slot-alerts', 'waitlist', 'waitlist/w1/checkout'].map((p) => `/api/clubs/club/${p}`),
  ];
  const body = { resourceId: 'x', startTime: '2027-01-05T10:00:00Z', endTime: '2027-01-05T11:30:00Z', partnerUserId: 'u2' };

  it.each(WRITES)('404 pour un joueur connecté, même adhérent : %s', async (url) => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.clubMember.findUnique.mockResolvedValue(null);
    const res = await request(app).post(url).set('Authorization', `Bearer ${token}`).send(body);
    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/_NOT_FOUND$/);
    expect(prismaMock.clubMembership.create).not.toHaveBeenCalled();
  });

  it('401 sans connexion', async () => {
    expect((await request(app).post('/api/reservations/hold').send(body)).status).toBe(401);
  });

  it('aucune adhésion créée par une route détournée', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue(null);
    prismaMock.clubMember.findUnique.mockResolvedValue(null);
    await expect(ensureActiveMembership('club', 'u1')).rejects.toThrow('CLUB_NOT_FOUND');
    expect(prismaMock.clubMembership.create).not.toHaveBeenCalled();
  });

  it('l’équipe, elle, peut adhérer', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue(null);
    prismaMock.clubMember.findUnique.mockResolvedValue({ id: 'm1' } as any);
    await expect(ensureActiveMembership('club', 'u1')).resolves.toEqual({ id: 'c1' });
    expect(prismaMock.clubMembership.create).toHaveBeenCalled();
  });
});

describe('isClosedFor', () => {
  afterEach(() => _setPublishedCacheTtl(0));

  it('club publié : ouvert, sans relire la base à chaque appel', async () => {
    _setPublishedCacheTtl(10_000);
    prismaMock.club.findUnique.mockResolvedValue({ ...closed, sitePublished: true } as any);
    expect(await isClosedFor('slug', 'club', undefined)).toBe(false);
    expect(await isClosedFor('slug', 'club', undefined)).toBe(false);
    expect(prismaMock.club.findUnique).toHaveBeenCalledTimes(1);
  });

  it('un club fermé n’est jamais mémorisé : publier agit tout de suite', async () => {
    _setPublishedCacheTtl(10_000);
    prismaMock.club.findUnique.mockResolvedValueOnce(closed as any).mockResolvedValueOnce({ ...closed, sitePublished: true } as any);
    expect(await isClosedFor('slug', 'club', undefined)).toBe(true);
    expect(await isClosedFor('slug', 'club', undefined)).toBe(false);
  });
});

// Une lecture sans connexion ajoutée demain doit choisir son camp : verrouillée, ou listée ici.
describe('garde : toute lecture sans connexion est verrouillée ou assumée', () => {
  const ASSUMED = new Set([
    '/_resolve/:slug', '/', '/:slug/sponsors', '/:slug/faq', '/:slug/pages/:kind', '/:slug/icon/:file', '/:slug',
    '/national',
    // Cartes de partage : le service rend déjà l'image de repli d'un club non publié.
    '/:slug/open-matches/:id/card.png', '/:slug/tournaments/:id/card.png', '/:slug/events/:id/card.png',
  ]);
  const dir = path.join(__dirname, '..');
  const files = [...fs.readdirSync(path.join(dir, 'clubs')).map((f) => `clubs/${f}`), 'tournaments.ts', 'events.ts', 'lessons.ts', 'resources.ts'];

  it.each(files)('%s', (file) => {
    const src = fs.readFileSync(path.join(dir, file), 'utf8');
    const open = [...src.matchAll(/router\.get\('([^']+)',(.*)/g)]
      .filter(([, p, rest]) => !/authMiddleware|openSiteOnly/.test(rest) && !ASSUMED.has(p)
        // Images et flux de discussion : jeton vérifié dans la route (`verifyStreamToken`).
        && !/\/(group-chat|chat)\/(messages\/:messageId\/image|stream)$/.test(p))
      .map(([, p]) => p);
    expect(open).toEqual([]);
  });
});
