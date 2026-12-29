import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';

// Le service de remise à neuf est simulé : cette route n'a rien à prouver de son contenu
// (le balayage et le rejeu sont testés chez eux), seulement qu'elle le câble et qu'elle GARDE.
// ⚠️ Le mock vit dans la factory : `jest.mock` est hoisté avant toute déclaration du fichier.
jest.mock('../../services/prospectDemo/reset', () => {
  const resetDemoClub = jest.fn(async () => undefined);
  const listDemoClubIds = jest.fn(async () => [] as string[]);
  return { resetDemoClub, listDemoClubIds, __mocks: { resetDemoClub } };
});
const { resetDemoClub } = (jest.requireMock('../../services/prospectDemo/reset') as {
  __mocks: { resetDemoClub: jest.Mock };
}).__mocks;

import app from '../../app';

const SECRET = process.env.JWT_SECRET!;
if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET manquant dans l environnement de test (.env)');
const superToken = jwt.sign({ id: 'admin', email: 'admin@x.fr' }, SECRET, { expiresIn: '1h' });

describe('POST /api/platform/demo-clubs/:slug/reset', () => {
  beforeEach(() => {
    resetDemoClub.mockClear();
    process.env.DEMO_PASSWORD = 'staff-motdepasse';
    prismaMock.user.findUnique.mockResolvedValue({ isSuperAdmin: true } as never); // requireSuperAdmin
  });

  it('remet à neuf le club vitrine', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', slug: 'demo' } as never);
    const res = await request(app)
      .post('/api/platform/demo-clubs/demo/reset')
      .set('Authorization', `Bearer ${superToken}`);
    expect(res.status).toBe(200);
    // ⚠️ On lit les arguments un par un plutôt que `toHaveBeenCalledWith(expect.anything(), …)` :
    // le client Prisma est un `mockDeep`, dont le proxy répond à `Symbol.toPrimitive` par
    // `undefined` — il s'égalise donc à `null` et fait échouer `expect.anything()`.
    const [, clubId, passwords] = resetDemoClub.mock.calls[0];
    expect(clubId).toBe('club-demo');
    expect(passwords).toMatchObject({ password: 'staff-motdepasse' });
  });

  it('refuse un club qui n’est pas une démonstration', async () => {
    // ⚠️ La garde est ICI, pas dans l'écran : `resetDemoClub` efface des réservations et
    // recrée un décor complet. Lancé sur un vrai club, il est irréparable.
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', slug: 'padel-arena-paris' } as never);
    const res = await request(app)
      .post('/api/platform/demo-clubs/padel-arena-paris/reset')
      .set('Authorization', `Bearer ${superToken}`);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('NOT_A_DEMO_CLUB');
    expect(resetDemoClub).not.toHaveBeenCalled();
  });

  it('refuse un slug inconnu', async () => {
    prismaMock.club.findUnique.mockResolvedValue(null as never);
    const res = await request(app)
      .post('/api/platform/demo-clubs/demo-inconnu/reset')
      .set('Authorization', `Bearer ${superToken}`);
    expect(res.status).toBe(404);
  });

  it('exige le super-admin', async () => {
    const res = await request(app).post('/api/platform/demo-clubs/demo/reset');
    expect(res.status).toBe(401);
  });
});
