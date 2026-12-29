import { prisma } from '../db/prisma';
import { makeClub } from './fixtures';
import { TasksService } from '../services/club/tasks.service';
import { CounterSearchService } from '../services/club/counterSearch.service';

const tasks = new TasksService();
const search = new CounterSearchService();
let a: Awaited<ReturnType<typeof makeClub>>;
let b: Awaited<ReturnType<typeof makeClub>>;
let bookingId: string;
beforeAll(async () => {
  a = await makeClub(3); b = await makeClub(1);
  await prisma.clubMember.createMany({ data: [{ clubId: a.club.id, userId: a.users[0].id }, { clubId: b.club.id, userId: b.users[0].id }] });
  for (const id of [a.users[1].id, b.users[0].id]) await prisma.user.update({ where: { id }, data: { firstName: 'Éléonore', lastName: 'Dürand', phone: '+33 6 12 34 56 78' } });
  await prisma.clubMembership.update({ where: { userId_clubId: { userId: a.users[1].id, clubId: a.club.id } }, data: { membershipNo: 'ADH-9876' } });
  const booking = await prisma.reservation.create({ data: { resourceId: a.resource.id, userId: a.users[2].id, status: 'CONFIRMED', title: 'Cours 100%_été', startTime: new Date('2026-07-10T22:30:00Z'), endTime: new Date('2026-07-10T23:30:00Z'), totalPrice: 40 } });
  bookingId = booking.id;
  await prisma.reservationParticipant.create({ data: { reservationId: booking.id, userId: a.users[1].id, share: 20 } });
  await prisma.reservation.create({ data: { resourceId: b.resource.id, userId: b.users[0].id, title: 'Cours 100%_été', startTime: new Date('2026-07-10T22:30:00Z'), endTime: new Date('2026-07-10T23:30:00Z'), totalPrice: 40 } });
});
afterAll(async () => { await prisma.$disconnect(); });

describe('counter search on PostgreSQL', () => {
  it.each(['eleonore durand', 'DURAND ÉLÉONORE', '06 12 34 56 78', '6.12.34.56.78'])('matches normalized name/phone and participants, within the club: %s', async (q) => {
    const result = await search.search(a.club.id, q);
    expect(result.members.map((m) => m.userId)).toEqual([a.users[1].id]);
    expect(result.reservations.map((r) => r.id)).toEqual([bookingId]);
    expect(result.reservations[0].date).toBe('2026-07-11');
  });
  it('finds membership numbers and reservation ids', async () => {
    expect((await search.search(a.club.id, 'ADH-9876')).members[0].userId).toBe(a.users[1].id);
    expect((await search.search(a.club.id, bookingId)).reservations[0].id).toBe(bookingId);
  });
  it('treats SQL metacharacters literally', async () => {
    expect((await search.search(a.club.id, '%_')).reservations.map((r) => r.id)).toEqual([bookingId]);
    expect((await search.search(a.club.id, "' OR 1=1 --")).members).toHaveLength(0);
  });
  it('excludes deleted accounts and hides their names in bookings', async () => {
    await prisma.user.update({ where: { id: a.users[1].id }, data: { deletedAt: new Date() } });
    expect((await search.search(a.club.id, 'eleonore')).members).toHaveLength(0);
    expect((await search.search(a.club.id, 'eleonore')).reservations).toHaveLength(0);
    await prisma.user.update({ where: { id: a.users[1].id }, data: { deletedAt: null } });
  });
  it('bounds results and signals that more matches exist', async () => {
    const extra = await makeClub(10);
    const rows = await search.search(extra.club.id, 'Joueur');
    expect(rows.members).toHaveLength(8); expect(rows.moreMembers).toBe(true);
  });
});

describe('shared tasks on PostgreSQL', () => {
  it('persists notes, assignee and civil date; only lists tasks in the requested club', async () => {
    const task = await tasks.create(a.club.id, a.users[0].id, { title: ' Rappeler Éléonore ', note: 'Après 18 h', assigneeId: a.users[0].id, dueDate: '2026-10-25' });
    expect(task.title).toBe('Rappeler Éléonore'); expect(task.dueDate).toBe('2026-10-25'); expect(task.createdBy?.id).toBe(a.users[0].id);
    expect((await tasks.list(b.club.id, b.users[0].id, {})).items).toHaveLength(0);
    await expect(tasks.update(b.club.id, b.users[0].id, task.id, { version: 1, status: 'DONE' })).rejects.toThrow('TASK_NOT_FOUND');
    const list = await tasks.list(a.club.id, a.users[0].id, { assignee: 'mine' });
    expect(list.items.some((t) => t.id === task.id)).toBe(true);
    expect(list.team.map((p) => p.id)).toEqual([a.users[0].id]);
    expect((await tasks.list(a.club.id, a.users[2].id, { assignee: 'mine' })).items).toHaveLength(0);
  });
  it('rejects assigning to another club or a player without staff rights', async () => {
    for (const id of [b.users[0].id, a.users[1].id]) await expect(tasks.create(a.club.id, a.users[0].id, { title: 'Test', assigneeId: id })).rejects.toThrow('TASK_ASSIGNEE_INVALID');
  });
  it('protects concurrent changes and preserves the winning note', async () => {
    const task = await tasks.create(a.club.id, a.users[0].id, { title: 'Concurrence' });
    const results = await Promise.allSettled(['Consigne A', 'Consigne B'].map((note) => tasks.update(a.club.id, a.users[0].id, task.id, { version: 1, note })));
    const winner = results.find((r) => r.status === 'fulfilled') as PromiseFulfilledResult<Awaited<ReturnType<typeof tasks.update>>>;
    const loser = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(winner.value.version).toBe(2); expect(loser.reason.message).toBe('TASK_CHANGED');
    expect((await prisma.clubTask.findUniqueOrThrow({ where: { id: task.id } })).note).toBe(winner.value.note);
  });
  it('requires an explicit date for deferral and allows completion/reopening without touching bookings', async () => {
    const task = await tasks.create(a.club.id, a.users[0].id, { title: 'À suivre' });
    await expect(tasks.update(a.club.id, a.users[0].id, task.id, { version: 1, status: 'DEFERRED' })).rejects.toThrow('VALIDATION_ERROR');
    const deferred = await tasks.update(a.club.id, a.users[0].id, task.id, { version: 1, status: 'DEFERRED', dueDate: '2026-10-28' });
    const done = await tasks.update(a.club.id, a.users[0].id, task.id, { version: deferred.version, status: 'DONE' });
    expect(done.completedAt).not.toBeNull();
    expect((await tasks.list(a.club.id, a.users[0].id, { view: 'done' })).items.map((t) => t.id)).toContain(task.id);
    const reopened = await tasks.update(a.club.id, a.users[0].id, task.id, { version: done.version, status: 'TODO' });
    expect(reopened.completedAt).toBeNull(); expect(reopened.version).toBe(4);
    expect((await prisma.reservation.findUniqueOrThrow({ where: { id: bookingId } })).status).toBe('CONFIRMED');
  });
});
