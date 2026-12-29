import { ClubTaskStatus, Prisma } from '@prisma/client';
import { DateTime } from 'luxon';
import { prisma } from '../../db/prisma';
import { serializableTx } from '../../db/serializable';

const person = { id: true, firstName: true, lastName: true, deletedAt: true } as const;
const include = { assignee: { select: person }, createdBy: { select: person }, updatedBy: { select: person } } as const;
type TaskRow = Prisma.ClubTaskGetPayload<{ include: typeof include }>;
const visiblePerson = (p: TaskRow['assignee']) => p && !p.deletedAt ? { id: p.id, firstName: p.firstName, lastName: p.lastName } : null;
const dto = (t: TaskRow) => ({
  id: t.id, title: t.title, note: t.note, status: t.status, assigneeId: visiblePerson(t.assignee)?.id ?? null,
  assignee: visiblePerson(t.assignee), createdBy: visiblePerson(t.createdBy), updatedBy: visiblePerson(t.updatedBy),
  dueDate: t.dueDate?.toISOString().slice(0, 10) ?? null, version: t.version,
  createdAt: t.createdAt.toISOString(), updatedAt: t.updatedAt.toISOString(), completedAt: t.completedAt?.toISOString() ?? null,
});

type TaskInput = { title?: string; note?: string; assigneeId?: string | null; dueDate?: Date | null; status?: ClubTaskStatus; version?: number };

function parseInput(body: unknown, patch: boolean): TaskInput {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('VALIDATION_ERROR');
  const raw = body as Record<string, unknown>;
  const allowed = new Set(['title', 'note', 'assigneeId', 'dueDate', 'status', ...(patch ? ['version'] : [])]);
  if (Object.keys(raw).some((key) => !allowed.has(key))) throw new Error('VALIDATION_ERROR');
  const input: TaskInput = {};
  if (!patch || raw.title !== undefined) {
    if (typeof raw.title !== 'string' || !raw.title.trim() || raw.title.trim().length > 160) throw new Error('VALIDATION_ERROR');
    input.title = raw.title.trim();
  }
  if (raw.note !== undefined) {
    if (typeof raw.note !== 'string' || raw.note.length > 4000) throw new Error('VALIDATION_ERROR');
    input.note = raw.note.trim();
  }
  if (raw.assigneeId !== undefined) {
    if (raw.assigneeId !== null && (typeof raw.assigneeId !== 'string' || !raw.assigneeId || raw.assigneeId.length > 100)) throw new Error('VALIDATION_ERROR');
    input.assigneeId = raw.assigneeId as string | null;
  }
  if (raw.dueDate !== undefined) {
    if (raw.dueDate === null) input.dueDate = null;
    else {
      if (typeof raw.dueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.dueDate)) throw new Error('VALIDATION_ERROR');
      const date = DateTime.fromISO(raw.dueDate, { zone: 'UTC' });
      if (!date.isValid || date.year < 1900) throw new Error('VALIDATION_ERROR');
      input.dueDate = date.toJSDate();
    }
  }
  if (raw.status !== undefined) {
    if (typeof raw.status !== 'string' || !Object.values(ClubTaskStatus).includes(raw.status as ClubTaskStatus)) throw new Error('VALIDATION_ERROR');
    input.status = raw.status as ClubTaskStatus;
  }
  if (patch) {
    if (!Number.isSafeInteger(raw.version) || Number(raw.version) < 1 || Object.keys(input).length === 0) throw new Error('VALIDATION_ERROR');
    input.version = raw.version as number;
  }
  return input;
}

async function validateAssignee(tx: Prisma.TransactionClient, clubId: string, assigneeId: string | null | undefined) {
  if (!assigneeId) return;
  const member = await tx.clubMember.findFirst({ where: { clubId, userId: assigneeId, user: { deletedAt: null, isSuperAdmin: false } }, select: { id: true } });
  if (!member) throw new Error('TASK_ASSIGNEE_INVALID');
}

export class TasksService {
  async list(clubId: string, userId: string, query: { view?: unknown; assignee?: unknown; page?: unknown }) {
    const view = query.view ?? 'active';
    const assignee = query.assignee ?? 'all';
    const page = query.page === undefined ? 0 : typeof query.page === 'string' && /^\d{1,6}$/.test(query.page) ? Number(query.page) : NaN;
    if (!['active', 'done'].includes(view as string) || !['all', 'mine'].includes(assignee as string) || !Number.isSafeInteger(page)) throw new Error('VALIDATION_ERROR');
    const where: Prisma.ClubTaskWhereInput = { clubId, status: view === 'done' ? 'DONE' : { not: 'DONE' }, ...(assignee === 'mine' ? { assigneeId: userId } : {}) };
    const [rows, total, staff] = await prisma.$transaction([
      prisma.clubTask.findMany({ where, include, take: 50, skip: page * 50, orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }, { id: 'asc' }] }),
      prisma.clubTask.count({ where }),
      prisma.clubMember.findMany({ where: { clubId, user: { deletedAt: null, isSuperAdmin: false } }, select: { user: { select: person } }, orderBy: { user: { lastName: 'asc' } } }),
    ], { isolationLevel: 'RepeatableRead' });
    return { items: rows.map(dto), total, page, pageSize: 50, viewerId: userId, team: staff.map((s) => visiblePerson(s.user)!) };
  }

  async create(clubId: string, userId: string, body: unknown) {
    const input = parseInput(body, false);
    if (input.status === 'DEFERRED' && !input.dueDate) throw new Error('VALIDATION_ERROR');
    return serializableTx(async (tx) => {
      await validateAssignee(tx, clubId, input.assigneeId);
      const row = await tx.clubTask.create({
        data: { ...input, title: input.title!, clubId, createdById: userId, updatedById: userId, completedAt: input.status === 'DONE' ? new Date() : null }, include,
      });
      return dto(row);
    });
  }

  async update(clubId: string, userId: string, id: string, body: unknown) {
    const { version, ...input } = parseInput(body, true);
    return serializableTx(async (tx) => {
      const current = await tx.clubTask.findFirst({ where: { clubId, id }, include });
      if (!current) throw new Error('TASK_NOT_FOUND');
      if (current.version !== version) throw new Error('TASK_CHANGED');
      await validateAssignee(tx, clubId, input.assigneeId);
      const status = input.status ?? current.status;
      const dueDate = input.dueDate === undefined ? current.dueDate : input.dueDate;
      if (status === 'DEFERRED' && !dueDate) throw new Error('VALIDATION_ERROR');
      const changed = await tx.clubTask.updateMany({
        where: { clubId, id, version },
        data: { ...input, version: { increment: 1 }, updatedById: userId, completedAt: status === 'DONE' ? current.completedAt ?? new Date() : null },
      });
      if (!changed.count) throw new Error('TASK_CHANGED');
      return dto(await tx.clubTask.findFirstOrThrow({ where: { clubId, id }, include }));
    });
  }
}
