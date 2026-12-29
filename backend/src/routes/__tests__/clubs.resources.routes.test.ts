import request from 'supertest';
import app from '../../app';
import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';

describe('GET /api/clubs/:slug/resources (galerie vitrine)', () => {
  it('200 anonyme, renvoie les terrains actifs du club', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE' } as any);
    prismaMock.resource.findMany.mockResolvedValue([
      { id: 'r1', name: 'Court 1', attributes: {}, price: 25, offPeakPrice: null,
        photoUrl: null, description: null, sponsor: null, clubSport: { sport: { key: 'padel', name: 'Padel' } } },
    ] as any);

    const res = await request(app).get('/api/clubs/padel-arena-paris/resources');

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].id).toBe('r1');
  });

  it('404 CLUB_NOT_FOUND si le club est suspendu', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'SUSPENDED' } as any);

    const res = await request(app).get('/api/clubs/padel-arena-paris/resources');

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('CLUB_NOT_FOUND');
  });
});
