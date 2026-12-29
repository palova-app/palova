import '../../__mocks__/redis';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../app';

const setCookies = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]) ?? [];

describe('POST /api/auth/demo-view', () => {
  it('ouvre une session de VISITE sur le gérant fictif de la démo générale', async () => {
    prismaMock.demoClub.findFirst.mockResolvedValue({ clubId: 'club-1' } as never);
    prismaMock.clubMember.findFirst.mockResolvedValue({ user: { id: 'g1', email: 'gerant.demo@demo.palova.fr', tokenVersion: 0 } } as never);
    const res = await request(app).post('/api/auth/demo-view');
    expect(res.status).toBe(200);
    const token = setCookies(res).find((c) => c.startsWith('pv_session='))!.split(';')[0].split('=')[1];
    // ⚠️ Sans ce claim, le visiteur aurait une vraie session de gérant.
    expect(jwt.verify(token, process.env.JWT_SECRET!)).toMatchObject({ id: 'g1', demoView: { clubId: 'club-1' } });
    expect(JSON.stringify(res.body)).not.toContain(token);
    expect(prismaMock.demoClub.findFirst.mock.calls[0][0]?.where).toEqual({ club: { slug: 'demo' } });
    expect(JSON.stringify(prismaMock.clubMember.findFirst.mock.calls[0][0]?.where)).toContain('@demo.palova.fr');
  });
  it('404 sans session quand la démo ou son gérant fictif manque', async () => {
    prismaMock.demoClub.findFirst.mockResolvedValue(null);
    const res = await request(app).post('/api/auth/demo-view');
    expect(res.status).toBe(404);
    expect(setCookies(res)).toHaveLength(0);
  });
});
