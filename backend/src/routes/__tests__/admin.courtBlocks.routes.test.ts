import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../app';
import { CourtBlockService } from '../../services/reservation/courtBlock.service';

const SECRET = process.env.JWT_SECRET!;
if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET manquant dans l environnement de test (.env)');
const token = jwt.sign({ id: 'staff-1', email: 's@x.fr' }, SECRET, { expiresIn: '1h' });

const asMember = (role = 'STAFF') => prismaMock.clubMember.findUnique.mockResolvedValue({ role } as any);
const url = (kind: 'tournaments' | 'events', id: string) => `/api/clubs/club-demo/admin/${kind}/${id}/courts`;
const body = { resourceIds: ['c1', 'c2'], fromHm: '09:00', toHm: '18:00' };
const result = { created: 4, requested: 4, blocks: [], conflicts: [] };

afterEach(() => jest.restoreAllMocks());

describe('PUT /admin/tournaments/:id/courts', () => {
  it('200 et transmet le club, l hote et la saisie au service', async () => {
    asMember();
    const spy = jest.spyOn(CourtBlockService.prototype, 'setCourtBlocks').mockResolvedValue(result as any);

    const res = await request(app).put(url('tournaments', 't1')).set('Authorization', `Bearer ${token}`).send(body);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(result);
    expect(spy).toHaveBeenCalledWith('club-demo', { kind: 'tournament', id: 't1' }, body);
  });

  it('un STAFF suffit (meme rang que la creation du tournoi)', async () => {
    asMember('STAFF');
    jest.spyOn(CourtBlockService.prototype, 'setCourtBlocks').mockResolvedValue(result as any);
    const res = await request(app).put(url('tournaments', 't1')).set('Authorization', `Bearer ${token}`).send(body);
    expect(res.status).toBe(200);
  });

  it('403 si l utilisateur n est pas de l equipe du club', async () => {
    prismaMock.clubMember.findUnique.mockResolvedValue(null as any);
    const res = await request(app).put(url('tournaments', 't1')).set('Authorization', `Bearer ${token}`).send(body);
    expect(res.status).toBe(403);
  });

  it('400 si resourceIds n est pas un tableau de chaines', async () => {
    asMember();
    const res = await request(app).put(url('tournaments', 't1')).set('Authorization', `Bearer ${token}`)
      .send({ ...body, resourceIds: 'c1' });
    expect(res.status).toBe(400);
  });

  it('400 si une heure n est pas au format HH:mm', async () => {
    asMember();
    const res = await request(app).put(url('tournaments', 't1')).set('Authorization', `Bearer ${token}`)
      .send({ ...body, fromHm: '9h' });
    expect(res.status).toBe(400);
  });

  it('409 END_TIME_REQUIRED quand l epreuve n a pas d heure de fin', async () => {
    asMember();
    jest.spyOn(CourtBlockService.prototype, 'setCourtBlocks').mockRejectedValue(new Error('END_TIME_REQUIRED'));
    const res = await request(app).put(url('tournaments', 't1')).set('Authorization', `Bearer ${token}`).send(body);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('END_TIME_REQUIRED');
  });

  it('404 TOURNAMENT_NOT_FOUND', async () => {
    asMember();
    jest.spyOn(CourtBlockService.prototype, 'setCourtBlocks').mockRejectedValue(new Error('TOURNAMENT_NOT_FOUND'));
    const res = await request(app).put(url('tournaments', 't1')).set('Authorization', `Bearer ${token}`).send(body);
    expect(res.status).toBe(404);
  });

  it('404 RESOURCE_NOT_FOUND quand un terrain demande n est pas un terrain actif du club', async () => {
    asMember();
    jest.spyOn(CourtBlockService.prototype, 'setCourtBlocks').mockRejectedValue(new Error('RESOURCE_NOT_FOUND'));
    const res = await request(app).put(url('tournaments', 't1')).set('Authorization', `Bearer ${token}`).send(body);
    expect(res.status).toBe(404);
  });
});

describe('GET /admin/tournaments/:id/courts', () => {
  it('200 et rend la vue derivee', async () => {
    asMember();
    const view = { resourceIds: ['c1'], fromHm: '09:00', toHm: '18:00', days: ['2026-03-14'], stale: false, blocks: [] };
    const spy = jest.spyOn(CourtBlockService.prototype, 'listCourtBlocks').mockResolvedValue(view as any);
    const res = await request(app).get(url('tournaments', 't1')).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(view);
    expect(spy).toHaveBeenCalledWith('club-demo', { kind: 'tournament', id: 't1' });
  });
});

describe('DELETE /admin/tournaments/:id/courts', () => {
  it('200 et libere tout', async () => {
    asMember();
    const spy = jest.spyOn(CourtBlockService.prototype, 'releaseCourtBlocks').mockResolvedValue({ released: 4 } as any);
    const res = await request(app).delete(url('tournaments', 't1')).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ released: 4 });
    expect(spy).toHaveBeenCalledWith('club-demo', { kind: 'tournament', id: 't1' });
  });
});

describe('POST /admin/tournaments/:id/courts/free-conflicts', () => {
  const freeUrl = `${url('tournaments', 't1')}/free-conflicts`;

  it('200 et transmet la liste NOMMEE par l ecran', async () => {
    asMember();
    const spy = jest.spyOn(CourtBlockService.prototype, 'freeConflicts').mockResolvedValue(result as any);
    const res = await request(app).post(freeUrl).set('Authorization', `Bearer ${token}`)
      .send({ ...body, reservationIds: ['r-marc', 'r-lucie'] });
    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledWith('club-demo', { kind: 'tournament', id: 't1' }, ['r-marc', 'r-lucie'], body);
  });

  it('400 si reservationIds n est pas un tableau de chaines', async () => {
    asMember();
    const res = await request(app).post(freeUrl).set('Authorization', `Bearer ${token}`)
      .send({ ...body, reservationIds: 'r-marc' });
    expect(res.status).toBe(400);
  });

  it('409 RESERVATION_NOT_IN_WINDOW', async () => {
    asMember();
    jest.spyOn(CourtBlockService.prototype, 'freeConflicts').mockRejectedValue(new Error('RESERVATION_NOT_IN_WINDOW'));
    const res = await request(app).post(freeUrl).set('Authorization', `Bearer ${token}`)
      .send({ ...body, reservationIds: ['r-x'] });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('RESERVATION_NOT_IN_WINDOW');
  });
});

describe('les memes quatre routes existent pour un event', () => {
  it('PUT /admin/events/:id/courts passe kind event', async () => {
    asMember();
    const spy = jest.spyOn(CourtBlockService.prototype, 'setCourtBlocks').mockResolvedValue(result as any);
    const res = await request(app).put(url('events', 'ev1')).set('Authorization', `Bearer ${token}`).send(body);
    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledWith('club-demo', { kind: 'event', id: 'ev1' }, body);
  });

  it('GET /admin/events/:id/courts', async () => {
    asMember();
    jest.spyOn(CourtBlockService.prototype, 'listCourtBlocks').mockResolvedValue({ resourceIds: [], fromHm: '09:00', toHm: '18:00', days: [], stale: false, blocks: [] } as any);
    expect((await request(app).get(url('events', 'ev1')).set('Authorization', `Bearer ${token}`)).status).toBe(200);
  });

  it('DELETE /admin/events/:id/courts', async () => {
    asMember();
    jest.spyOn(CourtBlockService.prototype, 'releaseCourtBlocks').mockResolvedValue({ released: 0 } as any);
    expect((await request(app).delete(url('events', 'ev1')).set('Authorization', `Bearer ${token}`)).status).toBe(200);
  });

  it('POST /admin/events/:id/courts/free-conflicts', async () => {
    asMember();
    jest.spyOn(CourtBlockService.prototype, 'freeConflicts').mockResolvedValue(result as any);
    const res = await request(app).post(`${url('events', 'ev1')}/free-conflicts`)
      .set('Authorization', `Bearer ${token}`).send({ ...body, reservationIds: [] });
    expect(res.status).toBe(200);
  });
});
