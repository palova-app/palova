import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../../app';
import { CounterSearchService } from '../../services/club/counterSearch.service';
import { TasksService } from '../../services/club/tasks.service';

jest.mock('../../services/club/counterSearch.service');
jest.mock('../../services/club/tasks.service');
const search = jest.mocked(CounterSearchService.prototype.search);
const list = jest.mocked(TasksService.prototype.list);
const create = jest.mocked(TasksService.prototype.create);
const update = jest.mocked(TasksService.prototype.update);
const base = '/api/clubs/club-a/admin';
const token = jwt.sign({ id: 'operator', email: 'staff@example.test' }, process.env.JWT_SECRET!, { expiresIn: '1h' });
const auth = { Authorization: `Bearer ${token}` };

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.clubMember.findUnique.mockResolvedValue({ userId: 'operator', clubId: 'club-a', role: 'STAFF' } as never);
});

describe('operations club scope and HTTP contract', () => {
  const routes = [
    () => request(app).get(`${base}/counter-search?q=Martin`),
    () => request(app).get(`${base}/tasks`),
    () => request(app).post(`${base}/tasks`).send({ title: 'Rappel' }),
    () => request(app).patch(`${base}/tasks/task1`).send({ version: 1, status: 'DONE' }),
  ];
  it.each(routes.map((call, i) => [i, call] as const))('requires authentication on operation %s', async (_i, call) => {
    expect((await call()).status).toBe(401);
    expect(search).not.toHaveBeenCalled(); expect(list).not.toHaveBeenCalled(); expect(create).not.toHaveBeenCalled(); expect(update).not.toHaveBeenCalled();
  });
  it.each(routes.map((call, i) => [i, call] as const))('denies nonstaff of the requested club on operation %s', async (_i, call) => {
    prismaMock.clubMember.findUnique.mockResolvedValue(null);
    expect((await call().set(auth)).status).toBe(403);
    expect(search).not.toHaveBeenCalled(); expect(list).not.toHaveBeenCalled(); expect(create).not.toHaveBeenCalled(); expect(update).not.toHaveBeenCalled();
  });
  it('allows STAFF search and scopes it to the authenticated club membership', async () => {
    search.mockResolvedValue({ members: [], reservations: [], timezone: 'Europe/Paris', moreMembers: false, moreReservations: false });
    expect((await request(app).get(`${base}/counter-search?q=Martin`).set(auth)).status).toBe(200);
    expect(search).toHaveBeenCalledWith('club-a', 'Martin');
  });
  it('uses the session identity for own tasks and creation, never the body', async () => {
    list.mockResolvedValue({ items: [], team: [], total: 0, page: 0, pageSize: 50, viewerId: 'operator' });
    expect((await request(app).get(`${base}/tasks?assignee=mine`).set(auth)).status).toBe(200);
    expect(list).toHaveBeenCalledWith('club-a', 'operator', { assignee: 'mine' });
    create.mockResolvedValue({ id: 'new' } as never);
    expect((await request(app).post(`${base}/tasks`).set(auth).send({ title: 'Rappel' })).status).toBe(201);
    expect(create).toHaveBeenCalledWith('club-a', 'operator', { title: 'Rappel' });
  });
  it.each([['TASK_CHANGED', 409], ['TASK_NOT_FOUND', 404], ['TASK_ASSIGNEE_INVALID', 400], ['VALIDATION_ERROR', 400]] as const)('maps %s without an internal-server error', async (code, status) => {
    update.mockRejectedValue(new Error(code));
    const res = await request(app).patch(`${base}/tasks/foreign`).set(auth).send({ version: 1, status: 'DONE' });
    expect(res.status).toBe(status); expect(res.body.error).toBe(code);
    expect(update).toHaveBeenCalledWith('club-a', 'operator', 'foreign', { version: 1, status: 'DONE' });
  });
});
