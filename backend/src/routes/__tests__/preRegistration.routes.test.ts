import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../app';

// Le service est mocké : ces tests gardent le CÂBLAGE (auth, rang, codes HTTP), pas le métier,
// qui vit dans preRegistration.service.test.ts.
jest.mock('../../services/caisse/preRegistration.service', () => {
  const svc = {
    requestPlan: jest.fn(), requestPackage: jest.fn(), listMine: jest.fn(), cancelMine: jest.fn(),
    listForClub: jest.fn(), accept: jest.fn(), refuse: jest.fn(),
  };
  return {
    PreRegistrationService: jest.fn().mockImplementation(() => svc),
    settleAcceptedPreRegistration: jest.fn(),
    __svc: svc,
  };
});
// eslint-disable-next-line @typescript-eslint/no-require-imports
const svc = require('../../services/caisse/preRegistration.service').__svc as Record<string, jest.Mock>;

const SECRET = process.env.JWT_SECRET!;
if (!SECRET) throw new Error('JWT_SECRET manquant');
const bearer = (id: string) => `Bearer ${jwt.sign({ id, email: `${id}@x.fr` }, SECRET, { expiresIn: '1h' })}`;

const memberRoles = (roles: Record<string, 'OWNER' | 'ADMIN' | 'STAFF'>) =>
  prismaMock.clubMember.findUnique.mockImplementation(((args: any) => {
    const userId = args?.where?.userId_clubId?.userId as string;
    const role = roles[userId];
    return Promise.resolve(role ? { userId, clubId: 'club-demo', role } : null);
  }) as any);

beforeEach(() => {
  Object.values(svc).forEach((f) => f.mockReset());
  memberRoles({ staff1: 'STAFF' });
});

describe('routes joueur', () => {
  it('401 sans session', async () => {
    const res = await request(app).post('/api/clubs/tc/offers/plans/p1/pre-register').send({});
    expect(res.status).toBe(401);
  });

  it('201 : demande une adhésion avec un commentaire', async () => {
    svc.requestPlan.mockResolvedValue({ id: 'r1', status: 'PENDING' });
    const res = await request(app).post('/api/clubs/tc/offers/plans/p1/pre-register')
      .set('Authorization', bearer('u1')).send({ comment: 'Pour Léa' });
    expect(res.status).toBe(201);
    expect(svc.requestPlan).toHaveBeenCalledWith('tc', 'u1', 'p1', 'Pour Léa');
  });

  it('201 : demande un carnet', async () => {
    svc.requestPackage.mockResolvedValue({ id: 'r2', status: 'PENDING' });
    const res = await request(app).post('/api/clubs/tc/offers/packages/t1/pre-register')
      .set('Authorization', bearer('u1')).send({});
    expect(res.status).toBe(201);
    expect(svc.requestPackage).toHaveBeenCalledWith('tc', 'u1', 't1', null);
  });

  it.each([
    ['PRE_REGISTRATION_EXISTS', 409], ['ALREADY_SUBSCRIBED', 409], ['OFFER_NOT_FOUND', 404],
    ['PLAN_NOT_SELLABLE', 404], ['VALIDATION_ERROR', 400],
  ])('%s → %i, jamais 500', async (code, status) => {
    svc.requestPlan.mockRejectedValue(new Error(code));
    const res = await request(app).post('/api/clubs/tc/offers/plans/p1/pre-register')
      .set('Authorization', bearer('u1')).send({});
    expect(res.status).toBe(status);
    expect(res.body.error).toBe(code);
  });

  it('liste ses demandes', async () => {
    svc.listMine.mockResolvedValue([{ id: 'r1' }]);
    const res = await request(app).get('/api/clubs/tc/me/pre-registrations').set('Authorization', bearer('u1'));
    expect(res.status).toBe(200);
    expect(svc.listMine).toHaveBeenCalledWith('tc', 'u1');
  });

  it('annule sa demande ; une demande déjà traitée → 409', async () => {
    svc.cancelMine.mockRejectedValue(new Error('PRE_REGISTRATION_NOT_PENDING'));
    const res = await request(app).post('/api/clubs/tc/me/pre-registrations/r1/cancel').set('Authorization', bearer('u1'));
    expect(res.status).toBe(409);
  });
});

describe('routes club', () => {
  const base = '/api/clubs/club-demo/admin/pre-registrations';

  it('403 pour un joueur qui n\'est pas de l\'équipe', async () => {
    const res = await request(app).get(base).set('Authorization', bearer('u1'));
    expect(res.status).toBe(403);
  });

  it('un STAFF voit la file', async () => {
    svc.listForClub.mockResolvedValue([]);
    const res = await request(app).get(base).set('Authorization', bearer('staff1'));
    expect(res.status).toBe(200);
    expect(svc.listForClub).toHaveBeenCalledWith('club-demo');
  });

  it('un STAFF accepte', async () => {
    svc.accept.mockResolvedValue({ id: 'r1', status: 'ACCEPTED' });
    const res = await request(app).post(`${base}/r1/accept`).set('Authorization', bearer('staff1'));
    expect(res.status).toBe(200);
    expect(svc.accept).toHaveBeenCalledWith('club-demo', 'r1', 'staff1');
  });

  it('un STAFF refuse avec un mot', async () => {
    svc.refuse.mockResolvedValue({ id: 'r1', status: 'REFUSED' });
    const res = await request(app).post(`${base}/r1/refuse`).set('Authorization', bearer('staff1')).send({ note: 'Complet' });
    expect(res.status).toBe(200);
    expect(svc.refuse).toHaveBeenCalledWith('club-demo', 'r1', 'staff1', 'Complet');
  });

  it('demande introuvable → 404, déjà traitée → 409', async () => {
    svc.accept.mockRejectedValueOnce(new Error('PRE_REGISTRATION_NOT_FOUND'));
    expect((await request(app).post(`${base}/r1/accept`).set('Authorization', bearer('staff1'))).status).toBe(404);
    svc.accept.mockRejectedValueOnce(new Error('PRE_REGISTRATION_NOT_PENDING'));
    expect((await request(app).post(`${base}/r1/accept`).set('Authorization', bearer('staff1'))).status).toBe(409);
  });
});
