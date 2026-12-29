import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import sharp from 'sharp';
import { Prisma } from '@prisma/client';

// Le service de démonstrations par prospect est simulé : ces routes n'ont rien à prouver de
// son contenu (le décor est testé chez lui), seulement qu'elles le câblent et traduisent ses
// codes d'erreur. Les mocks vivent DANS la factory — `jest.mock` est hoisté avant toute
// déclaration du fichier, une variable externe serait encore en zone morte.
jest.mock('../../services/prospectDemo/prospectDemo.service', () => {
  const prepare = jest.fn();
  const remove = jest.fn();
  const convert = jest.fn();
  return {
    ProspectDemoService: jest.fn(() => ({ prepare, remove, convert })),
    __demoMocks: { prepare, remove, convert },
  };
});
const demoMocks = (jest.requireMock('../../services/prospectDemo/prospectDemo.service') as {
  __demoMocks: { prepare: jest.Mock; remove: jest.Mock; convert: jest.Mock };
}).__demoMocks;

import app from '../../app';

const SECRET = process.env.JWT_SECRET!;
if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET manquant dans l environnement de test (.env)');
const tokenFor = (id: string) => jwt.sign({ id, email: `${id}@x.fr` }, SECRET, { expiresIn: '1h' });

describe('GET /api/platform/stats (autorisation)', () => {
  it('401 sans token', async () => {
    const res = await request(app).get('/api/platform/stats');
    expect(res.status).toBe(401);
  });

  it('403 avec un token de non super-admin', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: false } as any);
    const res = await request(app).get('/api/platform/stats').set('Authorization', `Bearer ${tokenFor('u1')}`);
    expect(res.status).toBe(403);
  });

  it('200 avec un token de super-admin', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as any);
    prismaMock.club.count.mockResolvedValue(0 as any);
    prismaMock.user.count.mockResolvedValue(0 as any);
    prismaMock.reservation.count.mockResolvedValue(0 as any);
    prismaMock.tournament.count.mockResolvedValue(0 as any);
    prismaMock.club.findMany.mockResolvedValue([] as any); // agrégat billing
    const res = await request(app).get('/api/platform/stats').set('Authorization', `Bearer ${tokenFor('admin')}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('clubs');
    expect(res.body).toHaveProperty('billing');
  });
});

describe('POST /api/platform/clubs', () => {
  const superToken = tokenFor('admin');
  const validBody = {
    club: { name: 'Nantes Padel', city: 'Nantes', sportKey: 'padel' },
    owner: { firstName: 'Léa', lastName: 'Roux', email: 'lea@nantes.fr', password: 'password123' },
  };

  it('201 crée le club + gérant', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as any); // requireSuperAdmin
    prismaMock.user.findFirst.mockResolvedValue(null as any);                    // email libre
    const tx = {
      clubSlugAlias: { findUnique: jest.fn().mockResolvedValue(null) },
      user: { create: jest.fn().mockResolvedValue({ id: 'u-new', email: 'lea@nantes.fr', firstName: 'Léa', lastName: 'Roux' }) },
      club: { create: jest.fn().mockResolvedValue({ id: 'club-new', slug: 'nantes-padel', name: 'Nantes Padel', status: 'ACTIVE' }) },
      clubMember: { create: jest.fn().mockResolvedValue({}) },
      sport: { findUnique: jest.fn().mockResolvedValue({ id: 'sport-padel', key: 'padel' }) },
      clubSport: { create: jest.fn().mockResolvedValue({}) },
      legalAcceptance: { createMany: jest.fn().mockResolvedValue({ count: 3 }) },
    };
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(tx));
    const res = await request(app).post('/api/platform/clubs').set('Authorization', `Bearer ${superToken}`).send(validBody);
    expect(res.status).toBe(201);
    expect(res.body.club.slug).toBe('nantes-padel');
  });

  it('409 si l email gérant est déjà pris', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as any);
    prismaMock.user.findFirst.mockResolvedValue({ id: 'u-exist' } as any);
    const res = await request(app).post('/api/platform/clubs').set('Authorization', `Bearer ${superToken}`).send(validBody);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('EMAIL_TAKEN');
  });

  it('400 si un champ requis manque', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as any);
    const res = await request(app).post('/api/platform/clubs').set('Authorization', `Bearer ${superToken}`)
      .send({ ...validBody, club: { name: '' } });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
  });
});

describe('GET /api/platform/clubs/:id/impersonation-targets', () => {
  const superToken = tokenFor('admin');

  it('200 renvoie la liste fusionnée', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as any);
    prismaMock.clubMember.findMany.mockResolvedValue([
      { userId: 'u1', role: 'STAFF', user: { firstName: 'Léa', lastName: 'Roux', email: 'lea@x.fr', isSuperAdmin: false } },
    ] as any);
    prismaMock.clubMembership.findMany.mockResolvedValue([] as any);
    const res = await request(app).get('/api/platform/clubs/club-1/impersonation-targets?q=lea')
      .set('Authorization', `Bearer ${superToken}`);
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([{ userId: 'u1', name: 'Léa Roux', email: 'lea@x.fr', role: 'STAFF' }]);
  });
});

describe('POST /api/platform/clubs/:id/impersonate', () => {
  const superToken = tokenFor('admin');

  beforeEach(() => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as any);
  });

  it('200 démarre une session et renvoie le jeton', async () => {
    prismaMock.user.findUnique
      .mockResolvedValueOnce({ deletedAt: null, tokenVersion: 0 } as any) // authMiddleware (revocation, appelant)
      .mockResolvedValueOnce({ isSuperAdmin: true } as any) // requireSuperAdmin (appelant)
      .mockResolvedValueOnce({
        isSuperAdmin: false, id: 'u1', email: 'lea@x.fr', firstName: 'Léa', lastName: 'Roux', tokenVersion: 0,
      } as any); // cible
    prismaMock.clubMember.findUnique.mockResolvedValue({ id: 'cm1' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', slug: 'arena' } as any);
    prismaMock.impersonationSession.create.mockResolvedValue({
      id: 'sess-1', expiresAt: new Date('2026-08-01T00:30:00Z'),
    } as any);

    const res = await request(app).post('/api/platform/clubs/club-1/impersonate')
      .set('Authorization', `Bearer ${superToken}`).send({ targetUserId: 'u1', reason: 'bug résa' });
    expect(res.status).toBe(200);
    expect(res.body.session.targetName).toBe('Léa Roux');
    expect(res.body.session.clubSlug).toBe('arena');
    expect(typeof res.body.token).toBe('string');
    // La session empruntée est posée en cookie, le jeton super-admin réel attend dans
    // pv_restore (HttpOnly) — plus jamais dans le sessionStorage de la page.
    const cookies = (res.headers['set-cookie'] as unknown as string[]) ?? [];
    expect(cookies.find((c) => c.startsWith(`pv_session=${res.body.token};`))).toMatch(/HttpOnly/);
    expect(cookies.find((c) => c.startsWith(`pv_restore=${superToken};`))).toMatch(/HttpOnly/);
  });

  it('400 TARGET_NOT_MEMBER si la cible n\'est pas membre du club', async () => {
    prismaMock.user.findUnique
      .mockResolvedValueOnce({ deletedAt: null, tokenVersion: 0 } as any) // authMiddleware (revocation, appelant)
      .mockResolvedValueOnce({ isSuperAdmin: true } as any) // requireSuperAdmin (appelant)
      .mockResolvedValueOnce({
        isSuperAdmin: false, id: 'u1', email: 'a@x.fr', firstName: 'A', lastName: 'B', tokenVersion: 0,
      } as any); // cible
    prismaMock.clubMember.findUnique.mockResolvedValue(null as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
    const res = await request(app).post('/api/platform/clubs/club-1/impersonate')
      .set('Authorization', `Bearer ${superToken}`).send({ targetUserId: 'u1' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('TARGET_NOT_MEMBER');
  });

  it('400 CANNOT_IMPERSONATE_SUPERADMIN', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      isSuperAdmin: true, id: 'u1', email: 'a@x.fr', firstName: 'A', lastName: 'B', tokenVersion: 0,
    } as any);
    const res = await request(app).post('/api/platform/clubs/club-1/impersonate')
      .set('Authorization', `Bearer ${superToken}`).send({ targetUserId: 'u1' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('CANNOT_IMPERSONATE_SUPERADMIN');
  });

  it('403 pour un non super-admin', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: false } as any);
    const res = await request(app).post('/api/platform/clubs/club-1/impersonate')
      .set('Authorization', `Bearer ${superToken}`).send({ targetUserId: 'u1' });
    expect(res.status).toBe(403);
  });
});

describe('PATCH /api/platform/clubs/:id', () => {
  const superToken = tokenFor('admin');

  it('200 met à jour le statut', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as any);
    prismaMock.club.update.mockResolvedValue({ id: 'club-demo', status: 'SUSPENDED' } as any);
    const res = await request(app).patch('/api/platform/clubs/club-demo').set('Authorization', `Bearer ${superToken}`)
      .send({ status: 'SUSPENDED' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('SUSPENDED');
  });

  it('404 si le club n existe pas', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as any);
    prismaMock.club.update.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('not found', { code: 'P2025', clientVersion: 'x' }),
    );
    const res = await request(app).patch('/api/platform/clubs/absent').set('Authorization', `Bearer ${superToken}`)
      .send({ status: 'ACTIVE' });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('CLUB_NOT_FOUND');
  });

  it('400 si le statut est invalide', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as any);
    const res = await request(app).patch('/api/platform/clubs/club-demo').set('Authorization', `Bearer ${superToken}`)
      .send({ status: 'BANNED' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
  });
});

describe('POST /api/platform/clubs/:id/billing/recount', () => {
  const superToken = tokenFor('admin');

  beforeEach(() => {
    prismaMock.reservation.findMany.mockResolvedValue([] as any);
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([] as any);
    prismaMock.eventRegistration.findMany.mockResolvedValue([] as any);
    prismaMock.lessonEnrollment.findMany.mockResolvedValue([] as any);
    prismaMock.memberPackage.findMany.mockResolvedValue([] as any);
    prismaMock.subscription.findMany.mockResolvedValue([] as any);
  });

  it('200 recompte et renvoie le nouveau compteur', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as any);
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1' } as any);
    prismaMock.reservation.findMany.mockResolvedValue([{ userId: 'u1', participants: [] }] as any);
    prismaMock.club.update.mockResolvedValue({} as any);

    const res = await request(app).post('/api/platform/clubs/club-1/billing/recount')
      .set('Authorization', `Bearer ${superToken}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: 'club-1', activeMemberCount: 1, observedTier: 0 });
  });

  it('404 si le club n existe pas', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as any);
    prismaMock.club.findUnique.mockResolvedValue(null as any);
    const res = await request(app).post('/api/platform/clubs/absent/billing/recount')
      .set('Authorization', `Bearer ${superToken}`);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('CLUB_NOT_FOUND');
  });
});

describe('POST /api/platform/clubs/:id/slug', () => {
  const superToken = tokenFor('admin');

  it('401 sans token', async () => {
    const res = await request(app).post('/api/platform/clubs/club-1/slug').send({ slug: 'nouveau' });
    expect(res.status).toBe(401);
  });

  it('403 avec un token de non super-admin', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: false } as any);
    const res = await request(app).post('/api/platform/clubs/club-1/slug')
      .set('Authorization', `Bearer ${tokenFor('u1')}`).send({ slug: 'nouveau' });
    expect(res.status).toBe(403);
  });

  it('200 change le slug et renvoie le club mis à jour', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as any); // requireSuperAdmin
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', slug: 'old-arena', name: 'Arena' } as any);
    const tx = {
      club: {
        findUnique: jest.fn().mockResolvedValue(null),
        update: jest.fn().mockResolvedValue({ id: 'club-1', slug: 'new-arena', name: 'Arena' }),
      },
      clubSlugAlias: {
        findUnique: jest.fn().mockResolvedValue(null),
        delete: jest.fn(),
        create: jest.fn().mockResolvedValue({}),
      },
    };
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(tx));
    const res = await request(app).post('/api/platform/clubs/club-1/slug')
      .set('Authorization', `Bearer ${superToken}`).send({ slug: 'New Arena' });
    expect(res.status).toBe(200);
    expect(res.body.slug).toBe('new-arena');
    expect(tx.clubSlugAlias.create).toHaveBeenCalledWith({ data: { slug: 'old-arena', clubId: 'club-1' } });
  });

  it('409 SLUG_TAKEN si le slug appartient à un autre club', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as any);
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', slug: 'old-arena', name: 'Arena' } as any);
    const tx = {
      club: { findUnique: jest.fn().mockResolvedValue({ id: 'club-2' }), update: jest.fn() },
      clubSlugAlias: { findUnique: jest.fn(), delete: jest.fn(), create: jest.fn() },
    };
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(tx));
    const res = await request(app).post('/api/platform/clubs/club-1/slug')
      .set('Authorization', `Bearer ${superToken}`).send({ slug: 'pris' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('SLUG_TAKEN');
  });

  it('400 SLUG_RESERVED pour www', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as any);
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', slug: 'old-arena', name: 'Arena' } as any);
    const res = await request(app).post('/api/platform/clubs/club-1/slug')
      .set('Authorization', `Bearer ${superToken}`).send({ slug: 'www' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('SLUG_RESERVED');
  });

  it('400 SLUG_INVALID pour un slug vide après normalisation', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as any);
    const res = await request(app).post('/api/platform/clubs/club-1/slug')
      .set('Authorization', `Bearer ${superToken}`).send({ slug: '!!!' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('SLUG_INVALID');
  });
});

// ⚠️ Les deux premiers cas assertent le payload en ENTIER (`toEqual`, pas `toMatchObject`) et
// doivent le rester : cette route est PUBLIQUE et appelée au rendu de chaque page de club. Un
// champ ajouté sans y penser y fuiterait — c'est précisément ce que l'assertion exhaustive a
// attrapé quand `demo` est arrivé. `demo: null` sur un club ordinaire EST l'assertion utile :
// le bandeau de démonstration, qui porte une adresse et un mot de passe, ne sort que pour un
// slug de démonstration.
describe('GET /api/clubs/_resolve/:slug', () => {
  it('renvoie moved:false pour un slug actuel, et AUCUN bandeau de démonstration', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ slug: 'arena', sitePublished: true } as any);
    const res = await request(app).get('/api/clubs/_resolve/arena');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ slug: 'arena', moved: false, published: true, insider: false, brand: null, demo: null });
  });

  it('renvoie moved:true + slug actuel pour un alias', async () => {
    prismaMock.club.findUnique.mockResolvedValue(null as any);
    prismaMock.clubSlugAlias.findUnique.mockResolvedValue({ club: { slug: 'nouveau', sitePublished: true } } as any);
    const res = await request(app).get('/api/clubs/_resolve/ancien');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ slug: 'nouveau', moved: true, published: true, insider: false, brand: null, demo: null });
  });

  // La route est en `optionalAuth` : un visiteur ANONYME doit obtenir une réponse, jamais un
  // 401 — sinon la page « ouverture prochaine » ne pourrait pas se rendre du tout.
  it('club non publié, visiteur anonyme : 200, dehors, avec la marque à peindre', async () => {
    prismaMock.club.findUnique.mockResolvedValue({
      id: 'c1', slug: 'neuf', name: 'Padel Neuf', tagline: null, logoUrl: null,
      accentColor: '#d6ff3f', backgroundTint: 'sable', titleFont: 'sport', sitePublished: false,
    } as any);
    const res = await request(app).get('/api/clubs/_resolve/neuf');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ published: false, insider: false });
    expect(res.body.brand).toMatchObject({ name: 'Padel Neuf', accentColor: '#d6ff3f' });
  });

  it('404 pour un libellé inconnu', async () => {
    prismaMock.club.findUnique.mockResolvedValue(null as any);
    prismaMock.clubSlugAlias.findUnique.mockResolvedValue(null as any);
    const res = await request(app).get('/api/clubs/_resolve/inconnu');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('CLUB_NOT_FOUND');
  });
});

// Le super-admin doit pouvoir VÉRIFIER à qui appartient une adresse avant de lui confier un
// club : rattacher à l'aveugle donnerait le club à un homonyme sur une faute de frappe.
describe('GET /api/platform/users/lookup', () => {
  const superToken = tokenFor('admin');
  beforeEach(() => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as any);
  });

  it('403 pour un non super-admin (même route, même garde que le reste de /platform)', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: false } as any);
    const res = await request(app).get('/api/platform/users/lookup?email=lea@x.fr')
      .set('Authorization', `Bearer ${superToken}`);
    expect(res.status).toBe(403);
  });

  it('renvoie l identité du compte trouvé', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'u1', firstName: 'Léa', lastName: 'Roux', deletedAt: null } as any);
    const res = await request(app).get('/api/platform/users/lookup?email=lea@x.fr')
      .set('Authorization', `Bearer ${superToken}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ found: true, id: 'u1', firstName: 'Léa', lastName: 'Roux' });
  });

  it('renvoie found:false pour une adresse inconnue', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null as any);
    const res = await request(app).get('/api/platform/users/lookup?email=inconnu@x.fr')
      .set('Authorization', `Bearer ${superToken}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ found: false });
  });
});

describe('POST /api/platform/clubs — rattachement d un compte existant', () => {
  const superToken = tokenFor('admin');
  beforeEach(() => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as any);
  });

  // 404 et non 409 : le super-admin a demandé un rattachement, l'adresse ne correspond à aucun
  // compte utilisable — ce n'est pas un conflit, c'est un introuvable.
  it('mappe OWNER_NOT_FOUND sur 404', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null as any);
    const res = await request(app).post('/api/platform/clubs')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ club: { name: 'Nantes Padel' }, owner: { email: 'inconnu@x.fr', attachExisting: true } });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'OWNER_NOT_FOUND' });
  });

  // Le raccord bout en bout : un drapeau perdu entre la route et le service retomberait sur
  // EMAIL_TAKEN sans que rien ne l'explique à l'écran.
  it('transmet bien attachExisting au service (raccord route → service)', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'u-joueur', email: 'lea@x.fr', firstName: 'Léa', lastName: 'Roux', deletedAt: null } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb({
      clubSlugAlias: { findUnique: jest.fn().mockResolvedValue(null) },
      user: { create: jest.fn() },
      club: { create: jest.fn().mockResolvedValue({ id: 'c1', slug: 'nantes-padel', name: 'Nantes Padel' }) },
      clubMember: { create: jest.fn().mockResolvedValue({}) },
      sport: { findUnique: jest.fn().mockResolvedValue(null) },
      clubSport: { create: jest.fn() },
      legalAcceptance: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
    }));
    const res = await request(app).post('/api/platform/clubs')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ club: { name: 'Nantes Padel' }, owner: { email: 'lea@x.fr', attachExisting: true } });
    expect(res.status).toBe(201);
    expect(res.body.owner).toMatchObject({ id: 'u-joueur' });
  });
});

describe('Démonstration préparée pour un prospect', () => {
  const superToken = tokenFor('admin');
  const FICHE = {
    name: 'Padel du Lac', address: '4 route', city: 'Annecy', postalCode: '74000',
    accent: '#096aca',
    courts: [{ coverage: 'indoor', price: 28, offPeakPrice: 22 }],
    weeklyHours: { 1: { open: '07:00', close: '23:00' } },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as any);
    process.env.DEMO_PASSWORD = 'motdepassedetest2026';
  });

  it('403 pour un non super-admin', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: false } as any);
    const res = await request(app).post('/api/platform/prospects/p1/demo')
      .set('Authorization', `Bearer ${tokenFor('u1')}`).send(FICHE);
    expect(res.status).toBe(403);
  });

  it('monte la démo et rend le slug', async () => {
    demoMocks.prepare.mockResolvedValue({ clubId: 'club-1', slug: 'demo-padel-du-lac', ownerEmail: 'g@demo.palova.fr' });
    const res = await request(app).post('/api/platform/prospects/p1/demo')
      .set('Authorization', `Bearer ${superToken}`).send(FICHE);
    expect(res.status).toBe(200);
    expect(res.body.slug).toBe('demo-padel-du-lac');
    expect(demoMocks.prepare).toHaveBeenCalledWith('p1', expect.objectContaining({ name: 'Padel du Lac' }), 'motdepassedetest2026');
  });

  it('400 sur une fiche invalide', async () => {
    demoMocks.prepare.mockRejectedValue(new Error('VALIDATION_ERROR'));
    const res = await request(app).post('/api/platform/prospects/p1/demo')
      .set('Authorization', `Bearer ${superToken}`).send({});
    expect(res.status).toBe(400);
  });

  it('409 si une démo existe déjà pour ce prospect', async () => {
    demoMocks.prepare.mockRejectedValue(new Error('DEMO_ALREADY_PREPARED'));
    const res = await request(app).post('/api/platform/prospects/p1/demo')
      .set('Authorization', `Bearer ${superToken}`).send(FICHE);
    expect(res.status).toBe(409);
  });

  it('500 lisible si DEMO_PASSWORD manque sur la machine', async () => {
    // ⚠️ Le mot de passe des comptes fictifs ne vient JAMAIS du formulaire : ils vivent dans
    // la base de production. Sans le réglage serveur, on refuse avant tout appel au service.
    delete process.env.DEMO_PASSWORD;
    const res = await request(app).post('/api/platform/prospects/p1/demo')
      .set('Authorization', `Bearer ${superToken}`).send(FICHE);
    expect(res.status).toBe(500);
    expect(res.body.error).toBe('DEMO_PASSWORD_MISSING');
    expect(demoMocks.prepare).not.toHaveBeenCalled();
  });

  it('supprime la démo', async () => {
    demoMocks.remove.mockResolvedValue(undefined);
    const res = await request(app).delete('/api/platform/prospects/p1/demo')
      .set('Authorization', `Bearer ${superToken}`);
    expect(res.status).toBe(200);
    expect(demoMocks.remove).toHaveBeenCalledWith('p1');
  });

  it('409 si on supprime une démo qui n’existe pas', async () => {
    demoMocks.remove.mockRejectedValue(new Error('NO_DEMO_PREPARED'));
    const res = await request(app).delete('/api/platform/prospects/p1/demo')
      .set('Authorization', `Bearer ${superToken}`);
    expect(res.status).toBe(409);
  });

  it('convertit en vrai club', async () => {
    demoMocks.convert.mockResolvedValue({ slug: 'padel-du-lac' });
    const res = await request(app).post('/api/platform/prospects/p1/demo/convert')
      .set('Authorization', `Bearer ${superToken}`).send({ ownerEmail: 'vrai@club.fr' });
    expect(res.status).toBe(200);
    expect(res.body.slug).toBe('padel-du-lac');
    expect(demoMocks.convert).toHaveBeenCalledWith('p1', 'vrai@club.fr');
  });

  it('400 si la conversion ne nomme pas le gérant', async () => {
    const res = await request(app).post('/api/platform/prospects/p1/demo/convert')
      .set('Authorization', `Bearer ${superToken}`).send({});
    expect(res.status).toBe(400);
    expect(demoMocks.convert).not.toHaveBeenCalled();
  });

  it('404 si le gérant nommé n’a pas de compte', async () => {
    demoMocks.convert.mockRejectedValue(new Error('OWNER_NOT_FOUND'));
    const res = await request(app).post('/api/platform/prospects/p1/demo/convert')
      .set('Authorization', `Bearer ${superToken}`).send({ ownerEmail: 'inconnu@club.fr' });
    expect(res.status).toBe(404);
  });

  it('enregistre le logo et propose une teinte du catalogue', async () => {
    prismaMock.club.update.mockResolvedValue({} as any);
    const png = await sharp({ create: { width: 32, height: 32, channels: 3, background: { r: 9, g: 106, b: 202 } } })
      .png().toBuffer();
    const res = await request(app).post('/api/platform/clubs/club-1/logo')
      .set('Authorization', `Bearer ${superToken}`)
      .attach('logo', png, 'logo.png');
    expect(res.status).toBe(200);
    expect(res.body.logoUrl).toMatch(/^\/uploads\/logos\//);
    expect(res.body.suggestedAccent).toBe('#096aca');
  });

  it('refuse un envoi sans fichier', async () => {
    const res = await request(app).post('/api/platform/clubs/club-1/logo')
      .set('Authorization', `Bearer ${superToken}`);
    expect(res.status).toBe(400);
  });
});
