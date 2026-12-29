import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../app';

// authMiddleware revérifie l'identité en base (tokenVersion/deletedAt, audit pré-MEP §2.2) ;
// cette suite n'a rien d'autre à faire avec Prisma (createClub est mocké en dessous).
jest.mock('../../db/prisma', () => ({
  __esModule: true,
  prisma: { user: { findUnique: jest.fn().mockResolvedValue({ deletedAt: null }) } },
}));

let mockCreateClub: jest.Mock;

jest.mock('../../services/club/club.service', () => ({
  ClubService: jest.fn().mockImplementation(() => ({
    createClub: (...a: unknown[]) => mockCreateClub(...a),
  })),
}));

const token = jwt.sign({ id: 'u1', email: 'u1@test.fr' }, process.env.JWT_SECRET!);

describe('routes clubs — POST /api/clubs', () => {
  beforeEach(() => {
    mockCreateClub = jest.fn();
  });

  it('mappe SIRET_INVALID sur 400', async () => {
    mockCreateClub.mockRejectedValue(new Error('SIRET_INVALID'));
    const res = await request(app)
      .post('/api/clubs')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Padel Test', siret: 'bad' });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'SIRET_INVALID' });
  });

  it('transmet siret, ownerPhone et acceptSaasTerms au service', async () => {
    mockCreateClub.mockResolvedValue({ id: 'club-1', slug: 'padel-test' });
    const res = await request(app)
      .post('/api/clubs')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Padel Test', siret: '44306184100047', ownerPhone: '0600000000', acceptSaasTerms: true });
    expect(res.status).toBe(201);
    expect(mockCreateClub).toHaveBeenCalledWith(
      expect.objectContaining({ siret: '44306184100047', ownerPhone: '0600000000', acceptSaasTerms: true }),
    );
  });

  it('mappe CGV_NOT_ACCEPTED sur 400', async () => {
    mockCreateClub.mockRejectedValue(new Error('CGV_NOT_ACCEPTED'));
    const res = await request(app)
      .post('/api/clubs')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Padel Test', siret: '44306184100047', ownerPhone: '0600000000' });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'CGV_NOT_ACCEPTED' });
  });
});

// Le vrai verrou de la phase pilote : masquer le bouton ne ferme rien, c'est cette route qui
// doit refuser. Cf. `utils/clubSignup.ts` pour le pourquoi (verrou par hôte ⇒ plateforme
// publique ⇒ /clubs/new atteignable par tout internet).
describe('routes clubs — POST /api/clubs, création en libre-service fermée', () => {
  const previous = process.env.CLUB_SELF_SIGNUP;
  beforeEach(() => { mockCreateClub = jest.fn(); process.env.CLUB_SELF_SIGNUP = 'off'; });
  afterAll(() => {
    if (previous === undefined) delete process.env.CLUB_SELF_SIGNUP;
    else process.env.CLUB_SELF_SIGNUP = previous;
  });

  it('répond 403 CLUB_SIGNUP_CLOSED', async () => {
    const res = await request(app)
      .post('/api/clubs')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Padel Test', siret: '44306184100047', ownerPhone: '0600000000', acceptSaasTerms: true });
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: 'CLUB_SIGNUP_CLOSED' });
  });

  it('n’atteint jamais le service (aucun club créé, aucun appel à l’API SIRET)', async () => {
    await request(app)
      .post('/api/clubs')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Padel Test', siret: '44306184100047', ownerPhone: '0600000000', acceptSaasTerms: true });
    expect(mockCreateClub).not.toHaveBeenCalled();
  });

  it('rouvre sur CLUB_SELF_SIGNUP=on sans rien changer d’autre', async () => {
    process.env.CLUB_SELF_SIGNUP = 'on';
    mockCreateClub.mockResolvedValue({ id: 'club-1', slug: 'padel-test' });
    const res = await request(app)
      .post('/api/clubs')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Padel Test', siret: '44306184100047', ownerPhone: '0600000000', acceptSaasTerms: true });
    expect(res.status).toBe(201);
    expect(mockCreateClub).toHaveBeenCalled();
  });
});
