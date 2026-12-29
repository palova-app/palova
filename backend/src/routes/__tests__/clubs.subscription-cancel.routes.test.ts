import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../app';

const SECRET = process.env.JWT_SECRET!;
if (!SECRET) throw new Error('JWT_SECRET manquant');
/** Jeton signé À L'APPEL : sous `useFakeTimers`, un jeton signé au chargement du module
 *  serait déjà « expiré » vis-à-vis de l'horloge simulée et l'auth renverrait 401. */
const bearer = () => `Bearer ${jwt.sign({ id: 'user-1', email: 'u@x.fr' }, SECRET, { expiresIn: '1h' })}`;

const url = '/api/clubs/padel-arena-paris/me/subscriptions/s1/cancel';

/** Abonnement reconduit de user-1, sans engagement en cours. */
const SUB = {
  id: 's1', clubId: 'club-1', userId: 'user-1', status: 'ACTIVE',
  billingMode: 'RECURRING', stripeSubscriptionId: null,
  expiresAt: new Date('2026-09-01T00:00:00Z'),
  commitmentEndsAt: null, freeExitSince: null,
};

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'ACTIVE' } as never);
  prismaMock.subscription.update.mockResolvedValue({ id: 's1' } as never);
});

it('un abonné programme lui-même l’arrêt de son abonnement', async () => {
  prismaMock.subscription.findUnique.mockResolvedValue(SUB as never);

  const res = await request(app).post(url).set('Authorization', bearer())
    .send({ cancelAt: '2026-09-01T00:00:00.000Z' });

  expect(res.status).toBe(200);
  expect(prismaMock.subscription.update).toHaveBeenCalledWith(expect.objectContaining({
    where: { id: 's1' },
    data: expect.objectContaining({
      cancelAt: new Date('2026-09-01T00:00:00.000Z'),
      // Un joueur qui exerce son droit ne « force » rien : le geste n'est pas anticipé.
      cancelIsEarly: false,
    }),
  }));
});

it('l’abonnement d’un autre joueur est introuvable, pas interdit', async () => {
  // Même erreur qu'un identifiant inexistant : ne pas révéler l'existence de l'abonnement
  // d'autrui à qui tenterait des identifiants au hasard.
  prismaMock.subscription.findUnique.mockResolvedValue({ ...SUB, userId: 'user-99' } as never);

  const res = await request(app).post(url).set('Authorization', bearer())
    .send({ cancelAt: '2026-09-01T00:00:00.000Z' });

  expect(res.status).toBe(404);
  expect(res.body.error).toBe('SUBSCRIPTION_NOT_FOUND');
  expect(prismaMock.subscription.update).not.toHaveBeenCalled();
});

it('un engagement en cours refuse l’arrêt anticipé, avec un code explicable', async () => {
  // Le joueur ne peut pas franchir son engagement de sa propre initiative (canForce: false).
  // Le 409 doit être LISIBLE : sans mappage, ce refus légitime sortirait en 500 opaque.
  prismaMock.subscription.findUnique.mockResolvedValue({
    ...SUB, commitmentEndsAt: new Date('2027-06-01T00:00:00Z'),
  } as never);

  const res = await request(app).post(url).set('Authorization', bearer())
    .send({ cancelAt: '2026-09-01T00:00:00.000Z' });

  expect(res.status).toBe(409);
  expect(res.body.error).toBe('COMMITMENT_NOT_ENDED');
});

it('la sortie libre lève l’engagement sans intervention du club', async () => {
  // Avis de reconduction non envoyé dans les délais (art. L215-1) : l'engagement n'est plus
  // opposable, `cancelFloor` est revenue à l'instant présent. C'est un DROIT, pas un geste
  // commercial — donc pas de cancelIsEarly.
  prismaMock.subscription.findUnique.mockResolvedValue({
    ...SUB,
    commitmentEndsAt: new Date('2027-06-01T00:00:00Z'),
    freeExitSince: new Date('2026-06-01T00:00:00Z'),
  } as never);

  const res = await request(app).post(url).set('Authorization', bearer())
    .send({ cancelAt: '2026-09-01T00:00:00.000Z' });

  expect(res.status).toBe(200);
  expect(prismaMock.subscription.update).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.objectContaining({ cancelIsEarly: false }),
  }));
});

it('une date invalide est refusée avant tout accès en base', async () => {
  const res = await request(app).post(url).set('Authorization', bearer()).send({ cancelAt: 'pas-une-date' });

  expect(res.status).toBe(400);
  expect(prismaMock.subscription.findUnique).not.toHaveBeenCalled();
});

it('sans authentification, la route est fermée', async () => {
  const res = await request(app).post(url).send({ cancelAt: '2026-09-01T00:00:00.000Z' });
  expect(res.status).toBe(401);
});
