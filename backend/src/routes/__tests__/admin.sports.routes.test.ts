import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../app';

const SECRET = process.env.JWT_SECRET!;
if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET manquant');
const token = () => jwt.sign({ id: 'staff1', email: 's@x.fr' }, SECRET, { expiresIn: '1h' });
const auth = { Authorization: `Bearer ${token()}` };
const base = '/api/clubs/club-demo/admin';

/** Le rang du demandeur, relu par requireClubMember à chaque requête. */
const asRole = (role: 'STAFF' | 'ADMIN' | 'OWNER') =>
  prismaMock.clubMember.findUnique.mockResolvedValue({ userId: 'staff1', clubId: 'club-demo', role } as any);

beforeEach(() => {
  jest.clearAllMocks();
  // Le lot est un geste de CONFIGURATION : l'écran /admin/settings est déjà réservé aux admins.
  asRole('ADMIN');
  prismaMock.$transaction.mockImplementation(((cb: any) => cb(prismaMock)) as any);
  (prismaMock.clubEventSeries.groupBy as jest.Mock).mockResolvedValue([]);
});

describe('PUT /api/clubs/:clubId/admin/sports', () => {
  it('401 sans token', async () => {
    const res = await request(app).put(`${base}/sports`).send({ items: [] });
    expect(res.status).toBe(401);
  });

  it('400 si items n\'est pas un tableau', async () => {
    const res = await request(app).put(`${base}/sports`).set(auth).send({});
    expect(res.status).toBe(400);
  });

  it('403 : un STAFF ne peut PAS appliquer le lot (comme POST et PATCH /sports)', async () => {
    asRole('STAFF');
    const res = await request(app).put(`${base}/sports`).set(auth).send({ items: [] });
    expect(res.status).toBe(403);
  });

  it('200 : applique le lot et renvoie la liste à jour, avec ce qui retient chaque sport', async () => {
    prismaMock.clubSport.findMany
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([{
        id: 'cs-1', slotStepMin: null, durationsMin: [60],
        sport: { id: 'tennis', key: 'tennis', name: 'Tennis', resourceNoun: 'Court', defaultDurationsMin: [60], surfaces: [], hasLighting: false },
        _count: { resources: 0, tournaments: 0, clubEvents: 0 },
      }] as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'tennis', published: true } as any);
    prismaMock.clubSport.create.mockResolvedValue({} as any);

    const res = await request(app).put(`${base}/sports`).set(auth).send({ items: [{ sportId: 'tennis', durationsMin: [60] }] });

    expect(res.status).toBe(200);
    expect(res.body).toEqual([{
      id: 'cs-1', slotStepMin: null, durationsMin: [60],
      sport: { id: 'tennis', key: 'tennis', name: 'Tennis', resourceNoun: 'Court', defaultDurationsMin: [60], surfaces: [], hasLighting: false },
      blockers: { resources: 0, tournaments: 0, events: 0, series: 0 },
      removable: true,
    }]);
  });

  it('400 VALIDATION_ERROR : durée invalide', async () => {
    prismaMock.clubSport.findMany.mockResolvedValueOnce([{ sportId: 'padel' }] as any);
    const res = await request(app).put(`${base}/sports`).set(auth).send({ items: [{ sportId: 'padel', durationsMin: [10] }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
  });

  it('409 SPORT_IN_USE : le sport retiré porte encore un terrain', async () => {
    // Sans l'entrée dans ERROR_STATUS, handleError passerait au filet général et le club
    // lirait « Erreur interne du serveur » alors que le service a nommé ce qui bloque.
    prismaMock.clubSport.findMany.mockResolvedValueOnce([{ id: 'cs-squash', sportId: 'squash' }] as any);
    (prismaMock.resource.count as jest.Mock).mockResolvedValue(1);
    (prismaMock.tournament.count as jest.Mock).mockResolvedValue(0);
    (prismaMock.clubEvent.count as jest.Mock).mockResolvedValue(0);
    (prismaMock.clubEventSeries.count as jest.Mock).mockResolvedValue(0);

    const res = await request(app).put(`${base}/sports`).set(auth)
      .send({ items: [], removedSportIds: ['squash'] });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('SPORT_IN_USE');
  });
});
