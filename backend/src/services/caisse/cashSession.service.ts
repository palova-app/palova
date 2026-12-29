import { Prisma, CashSession } from '@prisma/client';
import { DateTime } from 'luxon';
import { prisma } from '../../db/prisma';
import { serializableTx } from '../../db/serializable';
import { COLLECTED_STATUSES } from './accounting.service';
import { isDrawerMethod, expectedCashCents, varianceCents, isBusinessDate } from './cashDrawer';

type Db = Prisma.TransactionClient;
const cents = (v: unknown) => Math.round(Number(v) * 100);
const money = (v: number) => new Prisma.Decimal(v).div(100);
const optionalCents = (v: unknown) => v == null ? null : cents(v);
function cleanNote(v: unknown) {
  if (v != null && (typeof v !== 'string' || v.length > 2000)) throw new Error('VALIDATION_ERROR');
  return typeof v === 'string' ? v.trim() || null : null;
}
function validateAmount(v: number) {
  if (!Number.isSafeInteger(v) || v < 0 || v > 9999999999) throw new Error('VALIDATION_ERROR');
}
function checkVersion(session: CashSession | null, expected?: number) {
  if (expected === undefined) return;
  if (!Number.isSafeInteger(expected) || expected < 0) throw new Error('VALIDATION_ERROR');
  if ((session?.version ?? 0) !== expected) throw new Error('CASH_SESSION_CHANGED');
}

/** Le journal continue après clôture ; seule la signature est figée. */
export class CashSessionService {
  private async dayBounds(db: Db, clubId: string, businessDate: string) {
    if (!isBusinessDate(businessDate)) throw new Error('VALIDATION_ERROR');
    const club = await db.club.findUnique({ where: { id: clubId }, select: { timezone: true } });
    if (!club) throw new Error('CLUB_NOT_FOUND');
    const start = DateTime.fromISO(businessDate, { zone: club.timezone }).startOf('day');
    if (!start.isValid || start.toISODate() !== businessDate) throw new Error('VALIDATION_ERROR');
    return { start: start.toJSDate(), end: start.plus({ days: 1 }).toJSDate() };
  }

  private async drawerFlow(db: Db, clubId: string, start: Date, end: Date) {
    const [payments, refunds] = await Promise.all([
      db.payment.findMany({
        where: { clubId, createdAt: { gte: start, lt: end }, status: { in: [...COLLECTED_STATUSES] } },
        select: { amount: true, method: true },
      }),
      db.refund.findMany({ where: { clubId, createdAt: { gte: start, lt: end } }, select: { amount: true, method: true } }),
    ]);
    return {
      inCents: payments.reduce((sum, p) => sum + (isDrawerMethod(p.method) ? cents(p.amount) : 0), 0),
      outCents: refunds.reduce((sum, r) => sum + (isDrawerMethod(r.method) ? cents(r.amount) : 0), 0),
    };
  }

  private async readDay(db: Db, clubId: string, businessDate: string) {
    const { start, end } = await this.dayBounds(db, clubId, businessDate);
    const [session, flow] = await Promise.all([
      db.cashSession.findUnique({ where: { clubId_businessDate: { clubId, businessDate } } }),
      this.drawerFlow(db, clubId, start, end),
    ]);
    const opening = session ? cents(session.openingFloat) : 0;
    const closed = !!session?.closedAt;
    const expected = closed ? optionalCents(session?.expectedCash) : expectedCashCents(opening, flow.inCents, flow.outCents);
    const counted = optionalCents(session?.countedCash);
    return {
      businessDate, open: !!session && !closed, closed, version: session?.version ?? 0,
      openingFloatCents: opening,
      cashInCents: closed ? optionalCents(session?.closedCashIn) : flow.inCents,
      cashOutCents: closed ? optionalCents(session?.closedCashOut) : flow.outCents,
      liveCashInCents: flow.inCents, liveCashOutCents: flow.outCents,
      snapshotComplete: !closed || (session?.closedCashIn != null && session?.closedCashOut != null),
      expectedCents: expected, countedCents: counted,
      varianceCents: counted === null || expected === null ? null : varianceCents(counted, expected),
      note: session?.note ?? null, closedAt: session?.closedAt?.toISOString() ?? null,
      openedByUserId: session?.openedByUserId ?? null, closedByUserId: session?.closedByUserId ?? null,
      reopenedByUserId: session?.reopenedByUserId ?? null,
    };
  }

  async getDay(clubId: string, businessDate: string) {
    return serializableTx((tx) => this.readDay(tx, clubId, businessDate));
  }

  async open(clubId: string, businessDate: string, openingFloatCents: number, userId: string | null, expectedVersion?: number) {
    validateAmount(openingFloatCents);
    const run = () => serializableTx(async (tx) => {
      await this.dayBounds(tx, clubId, businessDate);
      const existing = await tx.cashSession.findUnique({ where: { clubId_businessDate: { clubId, businessDate } } });
      checkVersion(existing, expectedVersion);
      if (existing?.closedAt) throw new Error('CASH_SESSION_CLOSED');
      await tx.cashSession.upsert({
        where: { clubId_businessDate: { clubId, businessDate } },
        create: { clubId, businessDate, openingFloat: money(openingFloatCents), openedByUserId: userId, version: 1 },
        update: { openingFloat: money(openingFloatCents), version: { increment: 1 } },
      });
      return this.readDay(tx, clubId, businessDate);
    });
    // Deux créations simultanées peuvent lever P2002 plutôt que P2034.
    try { return await run(); }
    catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== 'P2002') throw e;
      return run(); // nouvelle transaction : contrôle de l'état et de la version
    }
  }

  private async record(tx: Db, session: CashSession, kind: 'CLOSE' | 'REOPEN', operatorId: string | null, note: string | null, at: Date) {
    const user = operatorId ? await tx.user.findUnique({
      where: { id: operatorId }, select: { firstName: true, lastName: true },
    }) : null;
    await tx.cashSessionEvent.create({ data: {
      clubId: session.clubId, businessDate: session.businessDate, sessionId: session.id,
      kind, occurredAt: at, operatorId,
      operatorName: user ? [user.firstName, user.lastName].filter(Boolean).join(' ') || null : null,
      note, openingFloat: session.openingFloat,
      cashIn: session.closedCashIn, cashOut: session.closedCashOut,
      expectedCash: session.expectedCash, countedCash: session.countedCash,
      snapshotComplete: session.closedCashIn != null && session.closedCashOut != null,
    } });
  }

  async close(clubId: string, businessDate: string, countedCashCents: number, note: string | null, userId: string | null, expectedVersion?: number) {
    validateAmount(countedCashCents);
    const normalizedNote = cleanNote(note);
    return serializableTx(async (tx) => {
      const { start, end } = await this.dayBounds(tx, clubId, businessDate);
      const session = await tx.cashSession.findUnique({ where: { clubId_businessDate: { clubId, businessDate } } });
      checkVersion(session, expectedVersion);
      if (!session) throw new Error('CASH_SESSION_NOT_OPEN');
      if (session.closedAt) throw new Error('CASH_SESSION_CLOSED');
      const flow = await this.drawerFlow(tx, clubId, start, end);
      const expected = expectedCashCents(cents(session.openingFloat), flow.inCents, flow.outCents);
      const data = {
        countedCash: money(countedCashCents), expectedCash: money(expected),
        closedCashIn: money(flow.inCents), closedCashOut: money(flow.outCents),
        note: normalizedNote, closedByUserId: userId, closedAt: new Date(),
      };
      await tx.cashSession.update({ where: { id: session.id }, data: { ...data, version: { increment: 1 } } });
      await this.record(tx, { ...session, ...data }, 'CLOSE', userId, normalizedNote, data.closedAt);
      return this.readDay(tx, clubId, businessDate);
    });
  }

  async reopen(clubId: string, businessDate: string, userId: string | null = null, note: string | null = null, expectedVersion?: number) {
    const normalizedNote = cleanNote(note);
    return serializableTx(async (tx) => {
      await this.dayBounds(tx, clubId, businessDate);
      const session = await tx.cashSession.findUnique({ where: { clubId_businessDate: { clubId, businessDate } } });
      checkVersion(session, expectedVersion);
      if (!session) throw new Error('CASH_SESSION_NOT_OPEN');
      if (!session.closedAt) throw new Error('CASH_SESSION_NOT_CLOSED');
      await this.record(tx, session, 'REOPEN', userId, normalizedNote, new Date());
      await tx.cashSession.update({
        where: { id: session.id },
        data: { closedAt: null, closedByUserId: null, expectedCash: null, countedCash: null,
          closedCashIn: null, closedCashOut: null, note: null,
          reopenedByUserId: userId, version: { increment: 1 } },
      });
      return this.readDay(tx, clubId, businessDate);
    });
  }

  async history(clubId: string, businessDate: string, cursor?: string, limit = 20) {
    await this.dayBounds(prisma, clubId, businessDate);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100 || (cursor && !/^[1-9]\d{0,18}$/.test(cursor))) throw new Error('VALIDATION_ERROR');
    if (cursor && BigInt(cursor) > 9223372036854775807n) throw new Error('VALIDATION_ERROR');
    if (cursor && !await prisma.cashSessionEvent.findFirst({ where: { id: BigInt(cursor), clubId, businessDate } })) throw new Error('VALIDATION_ERROR');
    const rows = await prisma.cashSessionEvent.findMany({
      where: { clubId, businessDate, ...(cursor ? { id: { lt: BigInt(cursor) } } : {}) },
      orderBy: { id: 'desc' }, take: limit + 1,
    });
    const items = rows.slice(0, limit).map((r) => {
      const expected = optionalCents(r.expectedCash), counted = optionalCents(r.countedCash);
      return {
        id: String(r.id), kind: r.kind, businessDate: r.businessDate, occurredAt: r.occurredAt.toISOString(),
        operatorId: r.operatorId, operatorName: r.operatorName, note: r.note,
        openingFloatCents: cents(r.openingFloat), cashInCents: optionalCents(r.cashIn), cashOutCents: optionalCents(r.cashOut),
        expectedCents: expected, countedCents: counted,
        varianceCents: counted == null || expected == null ? null : varianceCents(counted, expected),
        snapshotComplete: r.snapshotComplete,
      };
    });
    return { items, nextCursor: rows.length > limit ? items[items.length - 1].id : null };
  }

  async listClosed(clubId: string, from: string, to: string) {
    await this.dayBounds(prisma, clubId, from);
    await this.dayBounds(prisma, clubId, to);
    if (from > to) throw new Error('VALIDATION_ERROR');
    const rows = await prisma.cashSession.findMany({
      where: { clubId, businessDate: { gte: from, lte: to }, closedAt: { not: null } },
      orderBy: { businessDate: 'asc' },
      select: { businessDate: true, openingFloat: true, countedCash: true, expectedCash: true, note: true, closedAt: true, closedByUserId: true },
    });
    return rows.map((r) => ({
      businessDate: r.businessDate, openingFloatCents: cents(r.openingFloat),
      expectedCents: optionalCents(r.expectedCash), countedCents: optionalCents(r.countedCash),
      varianceCents: r.countedCash == null || r.expectedCash == null ? null : varianceCents(cents(r.countedCash), cents(r.expectedCash)),
      note: r.note, closedAt: r.closedAt!.toISOString(), closedByUserId: r.closedByUserId,
    }));
  }
}
