import request from 'supertest';
import jwt from 'jsonwebtoken';
import { prismaMock } from '../../__mocks__/prisma';
import '../../__mocks__/redis';
jest.mock('../../services/access/accessControl.service', () => ({
  accessControlEnabled: () => true,
  accessControl: { changed: jest.fn(), sweep: jest.fn(), viewsFor: jest.fn().mockResolvedValue({}), getSettings: jest.fn(), saveSettings: jest.fn(), listAreas: jest.fn(), testDoor: jest.fn(), retry: jest.fn() },
}));
import { accessControl } from '../../services/access/accessControl.service';
import app from '../../app';

const svc = accessControl as unknown as Record<string, jest.Mock>;
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
const auth = `Bearer ${jwt.sign({ id: 'u1', email: 'a@b.fr' }, process.env.JWT_SECRET)}`;
const member = (role: string) => prismaMock.clubMember.findUnique.mockResolvedValue({ clubId: 'c1', userId: 'u1', role } as never);
const url = '/api/clubs/c1/admin/access';

beforeEach(() => { for (const f of Object.values(svc)) f.mockClear(); svc.viewsFor.mockResolvedValue({}); });

describe('réglages du code de porte', () => {
  it.each(['STAFF', 'ADMIN'])('%s : refusé partout', async (role) => {
    member(role);
    expect((await request(app).get(url).set('Authorization', auth)).status).toBe(403);
    expect((await request(app).put(url).set('Authorization', auth).send({ mode: 'NONE' })).status).toBe(403);
    for (const p of ['areas', 'test', 'retry']) expect((await request(app).post(`${url}/${p}`).set('Authorization', auth).send({})).status).toBe(403);
    expect(svc.saveSettings).not.toHaveBeenCalled();
    expect(svc.testDoor).not.toHaveBeenCalled();
  });
  it('gérant : lit ses réglages ; un refus de la serrure ne le déconnecte pas (jamais 401)', async () => {
    member('OWNER');
    svc.getSettings.mockResolvedValue({ mode: 'NONE' });
    expect((await request(app).get(url).set('Authorization', auth)).body).toEqual({ mode: 'NONE' });
    svc.testDoor.mockRejectedValue(new Error('ACCESS_PROVIDER_AUTH'));
    const res = await request(app).post(`${url}/test`).set('Authorization', auth).send({ areaId: '101' });
    expect([res.status, res.body.error]).toEqual([409, 'ACCESS_PROVIDER_AUTH']);
  });
});

describe('GET /api/reservations/:id/access', () => {
  it('demande la connexion, et juge avec l\'identité du lecteur', async () => {
    expect((await request(app).get('/api/reservations/r1/access')).status).toBe(401);
    const res = await request(app).get('/api/reservations/r1/access').set('Authorization', auth);
    expect(res.body).toEqual({ access: null });
    expect(svc.viewsFor).toHaveBeenCalledWith(['r1'], 'u1');
  });
});
