import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../app';

const SECRET = process.env.JWT_SECRET!;
if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET manquant dans l environnement de test (.env)');
const token = jwt.sign({ id: 'admin-1', email: 'a@x.fr' }, SECRET, { expiresIn: '1h' });
const url = '/api/clubs/club-demo/admin/reservation-series/preview';

const OPEN = { 1: { open: '08:00', close: '22:00' } };
const asMember = (role = 'OWNER') => prismaMock.clubMember.findUnique.mockResolvedValue({ role } as any);
const okResource = (clubId = 'club-demo') => prismaMock.resource.findUnique.mockResolvedValue({
  clubId, openHour: 8, closeHour: 22, weeklyHours: null,
  club: { timezone: 'Europe/Paris', weeklyHours: OPEN },
} as any);

const plan = (over: Record<string, unknown> = {}) => ({
  freq: 'WEEKLY', weekdays: [1], startLocal: '18:00', durationMin: 90,
  startDate: '2026-03-02', end: { mode: 'DATE', date: '2026-03-23' },
  ...over,
});

const post = (body: object) => request(app).post(url).set('Authorization', `Bearer ${token}`).send(body);

describe('POST /api/clubs/:clubId/admin/reservation-series/preview', () => {
  it('rend une ligne par date, sans rien écrire', async () => {
    asMember(); okResource();
    prismaMock.reservation.findMany.mockResolvedValue([] as any);
    const res = await post({ resourceId: 'court-1', plan: plan() });
    expect(res.status).toBe(200);
    expect(res.body.rows.map((r: { date: string }) => r.date))
      .toEqual(['2026-03-02', '2026-03-09', '2026-03-16', '2026-03-23']);
    expect(res.body.willCreate).toBe(4);
    // ⚠️ Un APERÇU n'écrit pas : aucune transaction, aucune création.
    expect(prismaMock.reservation.create).not.toHaveBeenCalled();
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  // ⚠️ La lecture des occupants est UNE requête pour toute l'étendue de la série, jamais une
  // par occurrence : une série de 60 séances ferait 60 allers-retours.
  it('lit les occupants en UNE requête, et nomme celui qui gêne', async () => {
    asMember(); okResource();
    prismaMock.reservation.findMany.mockResolvedValue([{
      id: 'busy1', resourceId: 'court-1', status: 'CONFIRMED',
      startTime: new Date('2026-03-09T17:00:00Z'),
      endTime: new Date('2026-03-09T18:30:00Z'),
      user: { firstName: 'Marc', lastName: 'Dupont' },
      participants: [], payments: [{ amount: 25, refundedAmount: 0 }],
    }] as any);
    const res = await post({ resourceId: 'court-1', plan: plan() });
    expect(res.status).toBe(200);
    expect(prismaMock.reservation.findMany).toHaveBeenCalledTimes(1);
    const taken = res.body.rows.find((r: { state: string }) => r.state === 'TAKEN');
    expect(taken.date).toBe('2026-03-09');
    expect(taken.conflict.holderName).toBe('Marc Dupont');
    expect(res.body.willCreate).toBe(3);
  });

  it('400 sur un plan illisible', async () => {
    asMember(); okResource();
    const res = await post({ resourceId: 'court-1', plan: plan({ weekdays: [] }) });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
  });

  // ⚠️ Sans cette ligne dans ERROR_STATUS, le club lirait « Erreur interne du serveur » là où
  // le moteur a nommé exactement ce qu'il refuse.
  it('400 SERIES_TOO_LONG au-delà du plafond', async () => {
    asMember(); okResource();
    const res = await post({ resourceId: 'court-1', plan: plan({ freq: 'DAILY', end: { mode: 'DATE', date: '2027-03-02' } }) });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('SERIES_TOO_LONG');
  });

  it('400 sans terrain', async () => {
    asMember();
    const res = await post({ plan: plan() });
    expect(res.status).toBe(400);
  });

  it('403 sur le terrain d un AUTRE club', async () => {
    asMember(); okResource('club-autre');
    const res = await post({ resourceId: 'court-1', plan: plan() });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('CLUB_MISMATCH');
  });

  it('404 si le terrain n existe pas', async () => {
    asMember();
    prismaMock.resource.findUnique.mockResolvedValue(null as any);
    const res = await post({ resourceId: 'court-x', plan: plan() });
    expect(res.status).toBe(404);
  });
});
