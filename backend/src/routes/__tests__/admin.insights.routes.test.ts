import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';

/* eslint-disable @typescript-eslint/no-explicit-any */
const occupancyImpl = jest.fn();
const membersImpl = jest.fn();
const revenueImpl = jest.fn();
jest.mock('../../services/insights/insights.service', () => ({
  InsightsService: jest.fn().mockImplementation(() => ({
    occupancy: (...a: any[]) => occupancyImpl(...a),
    members: (...a: any[]) => membersImpl(...a),
    revenue: (...a: any[]) => revenueImpl(...a),
  })),
}));

import app from '../../app';

if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET manquant');
const auth = { Authorization: `Bearer ${jwt.sign({ id: 'u1', email: 'owner@x.fr' }, process.env.JWT_SECRET!)}` };
const base = '/api/clubs/club-demo/admin/insights';

const commeRole = (role: string) =>
  prismaMock.clubMember.findUnique.mockResolvedValue({ userId: 'u1', clubId: 'club-demo', role } as any);

beforeEach(() => {
  commeRole('ADMIN');
  occupancyImpl.mockReset().mockResolvedValue({ fromHour: 8, toHour: 22, gaps: [] });
  membersImpl.mockReset().mockResolvedValue({ young: false, churned: [] });
  revenueImpl.mockReset().mockResolvedValue({ byMonth: [], averageCents: 0 });
});

describe('GET /insights/*', () => {
  it('401 sans token', async () => {
    expect((await request(app).get(`${base}/occupancy`)).status).toBe(401);
  });

  /**
   * ⚠️ La barre de gauche cache « Comptabilité » au staff : hiérarchiser ne doit jamais rendre
   * visible ce qu'un autre écran masque. Ce test tombe si la garde ADMIN saute.
   */
  it('403 pour un STAFF sur la tendance de l argent', async () => {
    commeRole('STAFF');
    expect((await request(app).get(`${base}/revenue`).set(auth)).status).toBe(403);
    expect(revenueImpl).not.toHaveBeenCalled();
  });

  it('200 pour un ADMIN sur la tendance de l argent', async () => {
    expect((await request(app).get(`${base}/revenue`).set(auth)).status).toBe(200);
    expect(revenueImpl).toHaveBeenCalledWith('club-demo', expect.any(Date));
  });

  // ⚠️ Les deux autres blocs restent ouverts au comptoir : c'est lui qui décroche le téléphone
  // pour rappeler un habitué, et qui regarde la grille de la semaine.
  it('200 pour un STAFF sur l occupation et les membres', async () => {
    commeRole('STAFF');
    expect((await request(app).get(`${base}/occupancy`).set(auth)).status).toBe(200);
    expect((await request(app).get(`${base}/members`).set(auth)).status).toBe(200);
  });

  it('passe l identifiant du club et l heure courante au service', async () => {
    await request(app).get(`${base}/occupancy`).set(auth);
    expect(occupancyImpl).toHaveBeenCalledWith('club-demo', expect.any(Date));
  });
});
