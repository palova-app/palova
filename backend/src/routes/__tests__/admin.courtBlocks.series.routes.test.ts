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
const url = '/api/clubs/club-demo/admin/event-series/evser1/courts';
const body = { resourceIds: ['c1', 'c2'], fromHm: '09:00', toHm: '18:00' };

afterEach(() => jest.restoreAllMocks());

describe('PUT /admin/event-series/:id/courts', () => {
  it('200 et transmet le club, la serie et la saisie au service', async () => {
    asMember();
    const spy = jest.spyOn(CourtBlockService.prototype, 'setSeriesCourtBlocks')
      .mockResolvedValue({ createdSeries: [{ resourceId: 'c1', seriesId: 'b1', created: 3, skipped: [] }] });

    const res = await request(app).put(url).set('Authorization', `Bearer ${token}`).send(body);

    expect(res.status).toBe(200);
    expect(res.body.createdSeries).toHaveLength(1);
    expect(spy).toHaveBeenCalledWith('club-demo', 'evser1', body);
  });

  it('un STAFF suffit', async () => {
    asMember('STAFF');
    jest.spyOn(CourtBlockService.prototype, 'setSeriesCourtBlocks').mockResolvedValue({ createdSeries: [] });
    const res = await request(app).put(url).set('Authorization', `Bearer ${token}`).send(body);
    expect(res.status).toBe(200);
  });

  it('403 si l utilisateur n est pas de l equipe du club', async () => {
    prismaMock.clubMember.findUnique.mockResolvedValue(null as any);
    const res = await request(app).put(url).set('Authorization', `Bearer ${token}`).send(body);
    expect(res.status).toBe(403);
  });

  it('400 si resourceIds n est pas un tableau de chaines', async () => {
    asMember();
    const res = await request(app).put(url).set('Authorization', `Bearer ${token}`).send({ ...body, resourceIds: 'c1' });
    expect(res.status).toBe(400);
  });

  it('404 SERIES_NOT_FOUND', async () => {
    asMember();
    jest.spyOn(CourtBlockService.prototype, 'setSeriesCourtBlocks').mockRejectedValue(new Error('SERIES_NOT_FOUND'));
    const res = await request(app).put(url).set('Authorization', `Bearer ${token}`).send(body);
    expect(res.status).toBe(404);
  });

  it('409 SERIES_CANCELLED', async () => {
    asMember();
    jest.spyOn(CourtBlockService.prototype, 'setSeriesCourtBlocks').mockRejectedValue(new Error('SERIES_CANCELLED'));
    const res = await request(app).put(url).set('Authorization', `Bearer ${token}`).send(body);
    expect(res.status).toBe(409);
  });
});
