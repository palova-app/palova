import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';

const getView = jest.fn(), plan = jest.fn(), setTime = jest.fn(), send = jest.fn();
jest.mock('../../services/tournamentDraw/convocation.service', () => ({
  ConvocationService: jest.fn().mockImplementation(() => ({ getView, plan, setTime, send })),
}));
const resolveReferee = jest.fn(), assertRefereeOwnsTournament = jest.fn();
jest.mock('../../services/tournament/tournament.service', () => ({
  TournamentService: jest.fn().mockImplementation(() => ({ resolveReferee, assertRefereeOwnsTournament })),
}));
jest.mock('../../services/club/membership', () => ({ ensureActiveMembership: jest.fn().mockResolvedValue({ id: 'club-1' }) }));

import app from '../../app';

const token = jwt.sign({ id: 'u1', email: 'r@x.fr' }, process.env.JWT_SECRET!, { expiresIn: '1h' });
const auth = { Authorization: `Bearer ${token}` };
const doors = {
  'juge-arbitre': '/api/clubs/demo/me/referee/tournaments/t1/convocations',
  club: '/api/clubs/club-1/admin/tournaments/t1/convocations',
};

beforeEach(() => {
  jest.clearAllMocks();
  resolveReferee.mockResolvedValue(true);
  assertRefereeOwnsTournament.mockResolvedValue(undefined);
  for (const f of [getView, plan, setTime, send]) f.mockResolvedValue({ rows: [] });
  prismaMock.clubMember.findUnique.mockResolvedValue({ clubId: 'club-1', userId: 'u1', role: 'ADMIN' } as any);
});

describe.each(Object.entries(doors))('convocations — porte %s', (_name, base) => {
  it('les quatre gestes atteignent le service avec le bon club', async () => {
    const body = { start: '2099-12-23T18:00', matchMinutes: 45, courts: 4 };
    expect((await request(app).get(base).set(auth)).status).toBe(200);
    expect((await request(app).post(`${base}/plan`).set(auth).send(body)).status).toBe(200);
    expect((await request(app).patch(`${base}/r1`).set(auth).send({ at: '2099-12-23T19:00' })).status).toBe(200);
    expect((await request(app).post(`${base}/send`).set(auth)).status).toBe(200);
    expect(getView).toHaveBeenCalledWith('club-1', 't1');
    expect(plan).toHaveBeenCalledWith('club-1', 't1', body);
    expect(setTime).toHaveBeenCalledWith('club-1', 't1', 'r1', '2099-12-23T19:00');
    expect(send).toHaveBeenCalledWith('club-1', 't1', 'u1');
  });
  it.each(['CONVOCATION_PAST', 'CONVOCATION_NOTHING_TO_SEND', 'CONVOCATION_CLOSED'])('%s → 409', async (code) => {
    send.mockRejectedValue(new Error(code));
    const res = await request(app).post(`${base}/send`).set(auth);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe(code);
  });
  it('401 sans connexion', async () => { expect((await request(app).post(`${base}/send`)).status).toBe(401); });
});

it('un juge-arbitre n’envoie pas les convocations du tournoi d’un autre', async () => {
  assertRefereeOwnsTournament.mockRejectedValue(new Error('TOURNAMENT_NOT_YOURS'));
  expect((await request(app).post(`${doors['juge-arbitre']}/send`).set(auth)).status).toBe(403);
  expect(send).not.toHaveBeenCalled();
});
it('un simple membre ne passe pas par la porte du club', async () => {
  prismaMock.clubMember.findUnique.mockResolvedValue(null);
  expect((await request(app).post(`${doors.club}/send`).set(auth)).status).toBe(403);
  expect(send).not.toHaveBeenCalled();
});
