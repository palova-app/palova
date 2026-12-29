import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import app from '../../app';
import { managerToken, verifyManagerToken } from '../../services/prospect/managerToken';
import { prospectToken } from '../../services/prospect/prospectToken';
import { managerAccessFor } from '../../services/prospect/managerAccess';

// Bouton « Ouvrir votre espace gérant » de la lettre « ouverture prochaine » (2026-12-06).
const prospect = (over: Record<string, unknown> = {}) => ({
  status: 'TO_SEND', code: 'K7M2QX', demoClubId: 'club-demo-1', ...over,
});
const owner = (over: Record<string, unknown> = {}) => ({
  user: { id: 'u-gerant', email: 'gerant.demo-vibora@demo.palova.fr', tokenVersion: 0, deletedAt: null, ...over },
});

describe('managerToken', () => {
  it('se relit, et rend le prospect', () => {
    expect(verifyManagerToken(managerToken('p1'))).toBe('p1');
  });

  // ⚠️ Le jeton de désinscription circule dans les en-têtes List-Unsubscribe : il ne doit
  // JAMAIS ouvrir une session.
  it('refuse le jeton de désinscription du même prospect', () => {
    expect(verifyManagerToken(prospectToken('p1'))).toBeNull();
  });

  it('refuse un jeton retouché ou vide', () => {
    const t = managerToken('p1');
    expect(verifyManagerToken(t.slice(0, -2) + 'xx')).toBeNull();
    expect(verifyManagerToken('')).toBeNull();
    expect(verifyManagerToken('abc')).toBeNull();
  });
});

describe('managerAccessFor', () => {
  beforeEach(() => jest.clearAllMocks());

  it('démo dédiée + propriétaire → le compte gérant', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(prospect() as never);
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo-1', slug: 'demo-vibora' } as never);
    prismaMock.clubMember.findFirst.mockResolvedValue(owner() as never);

    const access = await managerAccessFor('p1');
    expect(access).toEqual({
      user: { id: 'u-gerant', email: 'gerant.demo-vibora@demo.palova.fr', tokenVersion: 0 },
      slug: 'demo-vibora', code: 'K7M2QX',
    });
    expect(prismaMock.clubMember.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { clubId: 'club-demo-1', role: 'OWNER' },
    }));
  });

  it('pas de démo dédiée → rien', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(prospect({ demoClubId: null }) as never);
    expect(await managerAccessFor('p1')).toBeNull();
  });

  it('prospect désinscrit → rien', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(prospect({ status: 'UNSUBSCRIBED' }) as never);
    expect(await managerAccessFor('p1')).toBeNull();
  });

  // ⚠️ La démo générique est partagée par tous les visiteurs : jamais de back-office dessus.
  it('la démo générique → rien', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(prospect() as never);
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo-1', slug: 'demo' } as never);
    expect(await managerAccessFor('p1')).toBeNull();
  });

  // ⚠️ Démo convertie en vrai club (« Il signe ») : le lien parti dans le mail ne doit plus rien
  // ouvrir, le compte est désormais celui d'un vrai gérant.
  it('un club qui n’est plus une démo → rien', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(prospect() as never);
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo-1', slug: 'vibora-padel-club' } as never);
    expect(await managerAccessFor('p1')).toBeNull();
  });

  it('propriétaire supprimé → rien', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(prospect() as never);
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo-1', slug: 'demo-vibora' } as never);
    prismaMock.clubMember.findFirst.mockResolvedValue(owner({ deletedAt: new Date() }) as never);
    expect(await managerAccessFor('p1')).toBeNull();
  });
});

describe('GET /api/invite/gerant', () => {
  beforeEach(() => jest.clearAllMocks());

  it('lien valide → session ouverte et renvoi vers le back-office de SA démo', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(prospect() as never);
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo-1', slug: 'demo-vibora' } as never);
    prismaMock.clubMember.findFirst.mockResolvedValue(owner() as never);

    const res = await request(app).get(`/api/invite/gerant?t=${encodeURIComponent(managerToken('p1'))}`);

    expect(res.status).toBe(302);
    expect(res.headers.location).toMatch(/demo-vibora\..*\/admin\?c=K7M2QX$/);
    expect(String(res.headers['set-cookie'])).toBeTruthy();
  });

  it('jeton faux → page d’explication, aucune session', async () => {
    const res = await request(app).get('/api/invite/gerant?t=faux.jeton');
    expect(res.status).toBe(404);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(prismaMock.prospectClub.findUnique).not.toHaveBeenCalled();
  });

  it('jeton de désinscription → refusé', async () => {
    const res = await request(app).get(`/api/invite/gerant?t=${encodeURIComponent(prospectToken('p1'))}`);
    expect(res.status).toBe(404);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('démo supprimée → page d’explication, aucune session', async () => {
    prismaMock.prospectClub.findUnique.mockResolvedValue(prospect({ demoClubId: null }) as never);
    const res = await request(app).get(`/api/invite/gerant?t=${encodeURIComponent(managerToken('p1'))}`);
    expect(res.status).toBe(404);
    expect(res.headers['set-cookie']).toBeUndefined();
  });
});
