import { Club, Prisma, WaitlistRequest } from '@prisma/client';
import { DateTime } from 'luxon';
import { prisma } from '../../db/prisma';
import { serializableTx } from '../../db/serializable';
import { resolveActiveClub, ensureActiveMembership } from '../club/membership';
import { waitlistPolicy, automaticDeadline, offerDeadline, canAutomaticallyBook, WaitlistPolicy } from './waitlistPolicy';
import { capacityOf } from '../../utils/courtType';
import { effectiveDurations, effectiveSlotStep, slotGridError } from '../reservation/slotGrid';
import { resolveWeeklyHours, WeeklyHours } from '../reservation/openingHours';
import { maxBookableInstant, BookingReleaseMode } from '../reservation/booking-window';
import { HOLD_TTL_SECONDS } from '../reservation/holdWindow';
import { classifySlot, OffPeakHours } from '../caisse/pricing';
import { releaseHoldLock } from '../reservation/holdLock';
import { invalidateClubAvailability } from '../reservation/availabilityCache';
import { SSEService } from '../infra/sse.service';
import { dispatch } from '../notification/dispatcher';
import { clubAppUrl, formatDateRangeFr } from '../../email/links';
import { RatingService } from '../rating/rating.service';
import { effectiveTeams, admitToGenderedMatch } from '../match/matchTeams';
import { reportError } from '../../observability/reportError';

const ACTIVE = ['WAITING', 'OFFERED', 'AVAILABLE'] as const;
const activeStatuses = [...ACTIVE];
const TERMINAL_ERRORS = new Set(['MEMBERSHIP_BLOCKED', 'MEMBER_NOT_FOUND', 'BOOKING_TOO_FAR', 'QUOTA_PEAK_REACHED',
  'QUOTA_OFFPEAK_REACHED', 'WAITLIST_SCHEDULE_CONFLICT', 'GENDER_TEAM_FULL', 'GENDER_NOT_FEMALE', 'SEX_REQUIRED']);
const resourceInclude = { clubSport: { include: { sport: true } } } satisfies Prisma.ResourceInclude;
type ResourceRow = Prisma.ResourceGetPayload<{ include: typeof resourceInclude }>;
export interface CreateWaitlistInput {
  matchId?: string; sportKey?: string; startTime?: string; endTime?: string; resourceIds?: string[];
  automaticUntil?: string; automaticNoticeHours?: number; maxPriceCents?: number; consent?: boolean;
  date?: string; from?: string; durationMinutes?: number;
}
function isoDate(value: unknown): Date {
  if (typeof value !== 'string' || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)) throw new Error('WAITLIST_INVALID');
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error('WAITLIST_INVALID');
  return date;
}
function isSlotValid(r: ResourceRow, club: Club, startTime: Date, endTime: Date) {
  return slotGridError({
    startTime, endTime,
    weeklyHours: resolveWeeklyHours(club.weeklyHours as WeeklyHours | null, r.weeklyHours as WeeklyHours | null, r),
    timezone: club.timezone,
    allowedDurationsMin: effectiveDurations(r.clubSport.durationsMin, r.clubSport.sport.defaultDurationsMin),
    slotStepMin: effectiveSlotStep(r.slotStepMin, r.clubSport.slotStepMin, (endTime.getTime() - startTime.getTime()) / 60_000),
  }) === null;
}
export class WaitlistService {
  async club(slug: string, userId: string, join = false) {
    const resolved = await (join ? ensureActiveMembership(slug, userId) : resolveActiveClub(slug, userId));
    return prisma.club.findUniqueOrThrow({ where: { id: resolved.id } });
  }
  async list(slug: string, userId: string) {
    const club = await this.club(slug, userId);
    const requests = await prisma.waitlistRequest.findMany({
      where: { clubId: club.id, userId, OR: [{ status: { in: activeStatuses } }, { updatedAt: { gt: new Date(Date.now() - 30 * 86_400_000) } }] },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: 120,
      include: { heldReservation: { select: { id: true, status: true, totalPrice: true } },
        match: { select: { title: true, resource: { select: { name: true } } } } },
    });
    const resources = await prisma.resource.findMany({ where: { clubId: club.id, isActive: true }, include: resourceInclude });
    return {
      serverNow: new Date().toISOString(), policy: waitlistPolicy(club.waitlistPolicy),
      automaticAvailable: !club.requireOnlinePayment,
      requests: requests.map(r => ({ ...r,
        automaticUntil: r.automaticUntil ? automaticDeadline(r.startTime, r.automaticUntil, waitlistPolicy(club.waitlistPolicy)) : null,
        resourceNames: resources.filter(x => r.resourceIds.includes(x.id)).map(x => x.name),
        offeredResourceName: resources.find(x => x.id === r.offeredResourceId)?.name ?? null,
      })),
      resources: resources.map(r => ({ id: r.id, name: r.name, sportKey: r.clubSport.sport.key,
        sportName: r.clubSport.sport.name, durations: effectiveDurations(r.clubSport.durationsMin, r.clubSport.sport.defaultDurationsMin) })),
    };
  }

  async create(slug: string, userId: string, input: CreateWaitlistInput) {
    const club = await this.club(slug, userId, true);
    const policy = waitlistPolicy(club.waitlistPolicy);
    if (!policy.enabled) throw new Error('WAITLIST_DISABLED');
    let startTime: Date, endTime: Date, sportKey: string, matchId: string | null = null;
    let resourceIds: string[] = [];
    if (input.matchId) {
      if (typeof input.matchId !== 'string' || input.automaticUntil) throw new Error('WAITLIST_INVALID');
      const match = await prisma.reservation.findFirst({ where: {
        id: input.matchId, status: 'CONFIRMED', visibility: 'PUBLIC', resource: { clubId: club.id, isActive: true },
      }, include: { resource: { include: resourceInclude }, participants: true } });
      if (!match) throw new Error('WAITLIST_NOT_FOUND');
      if (match.participants.some(p => p.userId === userId)) throw new Error('ALREADY_JOINED');
      matchId = match.id; startTime = match.startTime; endTime = match.endTime; sportKey = match.resource.clubSport.sport.key;
    } else {
      if (input.date !== undefined) {
        if (typeof input.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.date)
          || typeof input.from !== 'string' || !/^\d{2}:\d{2}$/.test(input.from)
          || !Number.isInteger(input.durationMinutes) || input.durationMinutes! < 15 || input.durationMinutes! > 480) throw new Error('WAITLIST_INVALID');
        const local = DateTime.fromISO(input.date + 'T' + input.from, { zone: club.timezone });
        if (!local.isValid || local.toFormat('yyyy-MM-dd HH:mm') !== input.date + ' ' + input.from
          || local.getPossibleOffsets().length !== 1) throw new Error('WAITLIST_INVALID');
        startTime = local.toJSDate(); endTime = local.plus({ minutes: input.durationMinutes }).toJSDate();
      } else {
        startTime = isoDate(input.startTime); endTime = isoDate(input.endTime);
      }
      if (typeof input.sportKey !== 'string' || !input.sportKey || input.sportKey.length > 40) throw new Error('WAITLIST_INVALID');
      sportKey = input.sportKey;
      if (input.resourceIds !== undefined && (!Array.isArray(input.resourceIds) || input.resourceIds.length > 50
        || input.resourceIds.some(id => typeof id !== 'string'))) throw new Error('WAITLIST_INVALID');
      resourceIds = [...new Set(input.resourceIds ?? [])];
      const resources = await this.resources(club.id, sportKey, resourceIds);
      if (resources.length === 0 || (resourceIds.length && resources.length !== resourceIds.length)
        || !resources.some(r => isSlotValid(r, club, startTime, endTime))) throw new Error('WAITLIST_INVALID');
    }
    const now = new Date();
    if (startTime <= now || endTime <= startTime || endTime.getTime() - startTime.getTime() > 8 * 3_600_000
      || startTime.getTime() > now.getTime() + 90 * 86_400_000) throw new Error('WAITLIST_INVALID');
    const member = await prisma.clubMembership.findUnique({ where: { userId_clubId: { userId, clubId: club.id } } });
    if (!matchId) {
      const latest = maxBookableInstant(DateTime.now().setZone(club.timezone),
        member?.isSubscriber ? club.memberBookingDays : club.publicBookingDays,
        club.bookingReleaseMode as BookingReleaseMode, member?.isSubscriber ? club.memberReleaseHour : club.publicReleaseHour);
      if (startTime.getTime() > latest.toMillis()) throw new Error('BOOKING_TOO_FAR');
    }
    let automaticUntil: Date | null = null;
    if (input.automaticUntil !== undefined || input.automaticNoticeHours !== undefined) {
      if (matchId) throw new Error('WAITLIST_INVALID');
      if (!policy.automaticEnabled || club.requireOnlinePayment) throw new Error('WAITLIST_AUTOMATIC_UNAVAILABLE');
      if (input.consent !== true || !Number.isInteger(input.maxPriceCents) || input.maxPriceCents! < 0
        || input.maxPriceCents! > 100_000) throw new Error('WAITLIST_INVALID');
      if (input.automaticNoticeHours !== undefined && (!Number.isFinite(input.automaticNoticeHours) || input.automaticNoticeHours < policy.minNoticeHours || input.automaticNoticeHours > 168)) throw new Error('WAITLIST_INVALID');
      const requested = input.automaticNoticeHours !== undefined ? new Date(startTime.getTime() - input.automaticNoticeHours * 3_600_000) : isoDate(input.automaticUntil);
      automaticUntil = automaticDeadline(startTime, requested, policy);
      if (automaticUntil <= now) throw new Error('WAITLIST_AUTOMATIC_EXPIRED');
    }
    const key = userId + ':' + club.id + ':' + (matchId ? 'match:' + matchId : sportKey + ':' + startTime.toISOString() + ':' + endTime.toISOString());
    let result: WaitlistRequest;
    try {
      result = await serializableTx(async tx => {
        if (await tx.waitlistRequest.count({ where: { userId, clubId: club.id, status: { in: activeStatuses } } }) >= 20) throw new Error('WAITLIST_LIMIT');
        if (await tx.waitlistRequest.findUnique({ where: { activeKey: key } })) throw new Error('WAITLIST_DUPLICATE');
        const conflict = await tx.reservation.count({ where: { status: 'CONFIRMED', startTime: { lt: endTime }, endTime: { gt: startTime },
          OR: [{ userId }, { participants: { some: { userId } } }] } });
        if (conflict) throw new Error('WAITLIST_SCHEDULE_CONFLICT');
        return tx.waitlistRequest.create({ data: {
          clubId: club.id, userId, matchId, sportKey, resourceIds, startTime, endTime, activeKey: key,
          automaticUntil, consentAt: automaticUntil ? now : null, maxPriceCents: automaticUntil ? input.maxPriceCents : null,
        } });
      });
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw new Error('WAITLIST_DUPLICATE');
      throw e;
    }
    await this.processClub(club.id).catch(e => reportError(e, { source: 'waitlist:create' }));
    return prisma.waitlistRequest.findUniqueOrThrow({ where: { id: result.id } });
  }

  async owned(slug: string, userId: string, id: string) {
    const club = await this.club(slug, userId);
    const req = await prisma.waitlistRequest.findFirst({ where: { id, userId, clubId: club.id }, include: { heldReservation: true } });
    if (!req) throw new Error('WAITLIST_NOT_FOUND');
    return { club, req };
  }
  async manual(slug: string, userId: string, id: string) {
    await this.owned(slug, userId, id);
    return serializableTx(async tx => {
      await tx.$queryRawUnsafe('SELECT id FROM waitlist_requests WHERE id = $1 FOR UPDATE', id);
      const req = await tx.waitlistRequest.findUniqueOrThrow({ where: { id } });
      if (!activeStatuses.includes(req.status as typeof activeStatuses[number])) throw new Error('WAITLIST_CHANGED');
      return tx.waitlistRequest.update({ where: { id }, data: { automaticUntil: null } });
    });
  }
  private async closePending(id: string, status: 'CANCELLED' | 'EXPIRED') {
    const snapshot = await prisma.waitlistRequest.findUniqueOrThrow({ where: { id }, include: { heldReservation: true } });
    const released = await serializableTx(async tx => {
      if (snapshot.heldReservation) await tx.$queryRawUnsafe('SELECT id FROM reservations WHERE id = $1 FOR UPDATE', snapshot.heldReservation.id);
      await tx.$queryRawUnsafe('SELECT id FROM waitlist_requests WHERE id = $1 FOR UPDATE', id);
      const current = await tx.waitlistRequest.findUniqueOrThrow({ where: { id }, include: { heldReservation: true } });
      if (current.status === 'CONFIRMED' || current.heldReservation?.status === 'CONFIRMED') {
        if (status === 'CANCELLED') throw new Error('WAITLIST_CHANGED');
        await tx.waitlistRequest.update({ where: { id }, data: { status: 'CONFIRMED', activeKey: null } });
        return null;
      }
      await tx.waitlistRequest.update({ where: { id }, data: { status, activeKey: null, automaticUntil: null } });
      if (current.heldReservation?.status !== 'PENDING') return null;
      await tx.reservation.update({ where: { id: current.heldReservation.id }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
      return current.heldReservation;
    });
    if (released) {
      await releaseHoldLock(released.resourceId, released.startTime, released.endTime);
      invalidateClubAvailability(snapshot.clubId);
      const event = { type: 'slot_released' as const, resourceId: released.resourceId, reservationId: released.id,
        startTime: released.startTime.toISOString(), endTime: released.endTime.toISOString() };
      SSEService.getInstance().broadcast(released.resourceId, event);
      SSEService.getInstance().broadcastClub(snapshot.clubId, event);
    }
  }

  async withdraw(slug: string, userId: string, id: string) {
    const { club, req } = await this.owned(slug, userId, id);
    await this.closePending(req.id, 'CANCELLED');
    await this.processClub(club.id).catch(e => reportError(e, { source: 'waitlist:withdraw' }));
    return { ok: true };
  }
  async checkout(slug: string, userId: string, id: string) {
    let { club, req } = await this.owned(slug, userId, id);
    if (req.matchId) throw new Error('WAITLIST_INVALID');
    if (req.status === 'AVAILABLE') {
      const resources = await this.resources(club.id, req.sportKey, req.resourceIds);
      for (const resource of resources) {
        if (!isSlotValid(resource, club, req.startTime, req.endTime) || !await this.slotFree(resource.id, req.startTime, req.endTime)) continue;
        const { ReservationService } = await import('../reservation/reservation.service');
        await new ReservationService().holdSlot({ resourceId: resource.id, userId, startTime: req.startTime, endTime: req.endTime,
          waitlist: { requestId: req.id, expiresAt: new Date(Math.min(Date.now() + HOLD_TTL_SECONDS * 1000, req.startTime.getTime())), opportunityKey: req.opportunityKey ?? '' } });
        break;
      }
      ({ club, req } = await this.owned(slug, userId, id));
    }
    if (req.status !== 'OFFERED' || !req.offerExpiresAt || req.offerExpiresAt <= new Date()
      || req.heldReservation?.status !== 'PENDING') throw new Error('WAITLIST_OFFER_EXPIRED');
    const resource = await prisma.resource.findUniqueOrThrow({ where: { id: req.heldReservation.resourceId }, include: resourceInclude });
    return { reservation: req.heldReservation, resource, expiresAt: req.offerExpiresAt,
      offPeak: classifySlot(club.offPeakHours as OffPeakHours | null, req.startTime, req.endTime, club.timezone) === 'OFF_PEAK' };
  }
  async resources(clubId: string, sportKey: string, resourceIds: string[]) {
    return prisma.resource.findMany({ where: { clubId, isActive: true,
      clubSport: { sport: { key: sportKey } }, ...(resourceIds.length ? { id: { in: resourceIds } } : {}),
    }, include: resourceInclude, orderBy: { id: 'asc' } });
  }
  async slotFree(resourceId: string, startTime: Date, endTime: Date) {
    return await prisma.reservation.count({ where: { resourceId, startTime: { lt: endTime }, endTime: { gt: startTime },
      OR: [{ status: 'CONFIRMED' }, { status: 'PENDING', createdAt: { gt: new Date(Date.now() - HOLD_TTL_SECONDS * 1000) } }],
    } }) === 0;
  }
  private async opportunity(req: WaitlistRequest, key: string, policy: WaitlistPolicy) {
    // Upsert never extends an existing budget, including after a process restart.
    return prisma.waitlistOpportunity.upsert({ where: { key }, update: {}, create: {
      key, clubId: req.clubId, priorityUntil: new Date(Date.now() + policy.priorityMinutes * 60_000),
    } });
  }
  private async notify(req: WaitlistRequest, club: Club) {
    if (req.notifiedAt || !['OFFERED', 'AVAILABLE'].includes(req.status)) return;
    const changed = await prisma.waitlistRequest.updateMany({ where: { id: req.id, status: req.status, notifiedAt: null }, data: { notifiedAt: new Date() } });
    if (!changed.count) return;
    const title = req.status === 'OFFERED' ? 'C’est votre tour' : 'Une disponibilité vous attend';
    const date = formatDateRangeFr(req.startTime, req.endTime, club.timezone);
    const body = req.status === 'OFFERED'
      ? date + '. Confirmez avant ' + DateTime.fromJSDate(req.offerExpiresAt!, { zone: club.timezone }).toFormat('HH:mm') + '.'
      : date + '. Sans priorité : le premier qui confirme obtient la place.';
    const user = await prisma.user.findUnique({ where: { id: req.userId }, select: { email: true } });
    const url = clubAppUrl(club.slug, '/me/demandes?focus=' + encodeURIComponent(req.id));
    // Only server-formatted dates and controlled text enter this email.
    await dispatch({ userId: req.userId, clubId: club.id, category: 'MY_GAMES', type: 'waitlist.offer',
      title, body, url, data: { requestId: req.id },
      email: user ? { to: user.email, subject: title + ' · Palova', text: body + '\n' + url,
        html: '<p>' + body + '</p><p><a href="' + url + '">Voir ma demande</a></p>' } : undefined,
    });
  }
  private async available(req: WaitlistRequest, club: Club, key: string) {
    const changed = await prisma.waitlistRequest.updateMany({ where: { id: req.id, status: 'WAITING' },
      data: { status: 'AVAILABLE', automaticUntil: null, opportunityKey: key, offeredResourceId: key.startsWith('slot:') ? key.split(':')[1] : req.offeredResourceId, offerExpiresAt: null, notifiedAt: null } });
    if (changed.count) await this.notify({ ...req, status: 'AVAILABLE', notifiedAt: null }, club);
  }

  async processClub(clubId: string) {
    const club = await prisma.club.findUnique({ where: { id: clubId } });
    if (!club || club.status !== 'ACTIVE') return;
    const policy = waitlistPolicy(club.waitlistPolicy);
    let cursor: string | undefined;
    while (true) {
    const requests: Prisma.WaitlistRequestGetPayload<{ include: { heldReservation: true } }>[] = await prisma.waitlistRequest.findMany({
      where: { clubId, OR: [{ status: { in: ['WAITING', 'OFFERED'] } }, { status: 'AVAILABLE', startTime: { lte: new Date() } }] },
      include: { heldReservation: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 500,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    for (const req of requests) {
      try {
        const now = new Date();
        if (req.heldReservation?.status === 'CONFIRMED') {
          await prisma.waitlistRequest.updateMany({ where: { id: req.id, status: { in: activeStatuses } }, data: { status: 'CONFIRMED', activeKey: null } }); continue;
        }
        if (req.startTime <= now || req.status === 'OFFERED' && (!req.offerExpiresAt || req.offerExpiresAt <= now
          || req.heldReservation?.status === 'CANCELLED')) {
          await this.closePending(req.id, 'EXPIRED'); continue;
        }
        if (req.status === 'OFFERED') { await this.notify(req, club); continue; }
        if (!policy.enabled || req.status === 'AVAILABLE') continue;
        const member = await prisma.clubMembership.findUnique({ where: { userId_clubId: { userId: req.userId, clubId } } });
        if (!member || member.status !== 'ACTIVE') throw new Error('MEMBERSHIP_BLOCKED');
        const busy = await prisma.reservation.count({ where: { status: 'CONFIRMED', startTime: { lt: req.endTime }, endTime: { gt: req.startTime },
          OR: [{ userId: req.userId }, { participants: { some: { userId: req.userId } } }] } });
        if (busy) throw new Error('WAITLIST_SCHEDULE_CONFLICT');
        if (req.matchId) { await this.processMatchRequest(req, club, policy); continue; }
        for (const resource of await this.resources(clubId, req.sportKey, req.resourceIds)) {
          const key = 'slot:' + resource.id + ':' + req.startTime.toISOString() + ':' + req.endTime.toISOString();
          if (!isSlotValid(resource, club, req.startTime, req.endTime)) continue;
          if (!await this.slotFree(resource.id, req.startTime, req.endTime)) {
            // A confirmed booking closes a release cycle; a temporary hold never resets it.
            const confirmed = await prisma.reservation.count({ where: { resourceId: resource.id, status: 'CONFIRMED',
              startTime: { lt: req.endTime }, endTime: { gt: req.startTime } } });
            if (confirmed) await prisma.waitlistOpportunity.deleteMany({ where: { key } });
            continue;
          }
          const opportunity = await this.opportunity(req, key, policy);
          const until = offerDeadline(new Date(), req.startTime, opportunity.priorityUntil, policy);
          if (until <= new Date()) { await this.available(req, club, key); break; }
          const { ReservationService } = await import('../reservation/reservation.service');
          const svc = new ReservationService();
          let held;
          try {
            held = await svc.holdSlot({ resourceId: resource.id, userId: req.userId, startTime: req.startTime, endTime: req.endTime,
              waitlist: { requestId: req.id, expiresAt: until, opportunityKey: key } });
          } catch (e) {
            if (['SLOT_ALREADY_HELD', 'SLOT_NOT_AVAILABLE', 'WAITLIST_PRICE_CHANGED'].includes((e as Error).message)) continue;
            throw e;
          }
          if (!club.requireOnlinePayment && canAutomaticallyBook(new Date(), req, policy, Math.round(Number(held.totalPrice) * 100))) {
            try { await svc.confirmReservation(held.id, req.userId, { waitlistAutomatic: true }); }
            catch (e) {
              await prisma.waitlistRequest.updateMany({ where: { id: req.id, status: 'OFFERED' },
                data: { automaticUntil: null, lastError: (e as Error).message } });
            }
          }
          const updated = await prisma.waitlistRequest.findUniqueOrThrow({ where: { id: req.id } });
          await this.notify(updated, club); break;
        }
      } catch (e) {
        const reason = (e as Error).message;
        if (TERMINAL_ERRORS.has(reason)) await prisma.waitlistRequest.updateMany({ where: { id: req.id, status: 'WAITING' },
          data: { status: 'EXPIRED', activeKey: null, lastError: reason } });
        else reportError(e, { source: 'waitlist:process', requestId: req.id });
      }
    }
    if (requests.length < 500) break;
    cursor = requests[requests.length - 1].id;
    }
  }

  private async processMatchRequest(req: WaitlistRequest, club: Club, policy: WaitlistPolicy) {
    const match = await prisma.reservation.findFirst({ where: { id: req.matchId!, status: 'CONFIRMED', visibility: 'PUBLIC', resource: { clubId: club.id, isActive: true } },
      include: { resource: { include: resourceInclude }, participants: { include: { user: { select: { sex: true } } } } } });
    if (!match || match.startTime.getTime() !== req.startTime.getTime() || match.endTime.getTime() !== req.endTime.getTime()) {
      await prisma.waitlistRequest.updateMany({ where: { id: req.id, status: 'WAITING' }, data: { status: 'EXPIRED', activeKey: null, lastError: 'MATCH_NOT_JOINABLE' } }); return;
    }
    const capacity = capacityOf(req.sportKey, match.resource.attributes, match.playFormat);
    const key = 'match:' + match.id;
    if (match.participants.length >= capacity) { await prisma.waitlistOpportunity.deleteMany({ where: { key } }); return; }
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.userId }, select: { sex: true } });
    if (match.matchGender) admitToGenderedMatch(match.matchGender, user.sex,
      effectiveTeams(match.participants, capacity).map(p => ({ team: p.team, sex: p.user.sex })), Math.max(1, Math.floor(capacity / 2)), null);
    if (club.levelSystemEnabled && (match.targetLevelMin !== null || match.targetLevelMax !== null)) {
      const levels = await new RatingService().getLevelsBySport([{ userId: req.userId, sportKey: req.sportKey }]);
      const level = levels[req.userId + ':' + req.sportKey]?.level;
      if (level == null || level < (match.targetLevelMin ?? 0) || level > (match.targetLevelMax ?? 8)) return;
    }
    const opportunity = await this.opportunity(req, key, policy);
    const until = offerDeadline(new Date(), req.startTime, opportunity.priorityUntil, policy);
    if (until <= new Date()) { await this.available(req, club, key); return; }
    const offered = await serializableTx(async tx => {
      await tx.$queryRawUnsafe('SELECT id FROM reservations WHERE id = $1 FOR UPDATE', match.id);
      const current = await tx.reservation.findUnique({ where: { id: match.id }, select: { status: true, visibility: true } });
      if (current?.status !== 'CONFIRMED' || current.visibility !== 'PUBLIC') return null;
      const parts = await tx.reservationParticipant.count({ where: { reservationId: match.id } });
      const holds = await tx.waitlistRequest.count({ where: { matchId: match.id, status: 'OFFERED', offerExpiresAt: { gt: new Date() } } });
      if (parts + holds >= capacity) return null;
      const updated = await tx.waitlistRequest.updateMany({ where: { id: req.id, status: 'WAITING' },
        data: { status: 'OFFERED', offerExpiresAt: until, opportunityKey: key, offeredResourceId: match.resourceId, notifiedAt: null } });
      return updated.count ? tx.waitlistRequest.findUnique({ where: { id: req.id } }) : null;
    });
    if (offered) await this.notify(offered, club);
  }
  async adminList(clubId: string) {
    const club = await prisma.club.findUniqueOrThrow({ where: { id: clubId } });
    const where = { clubId, status: { in: activeStatuses }, startTime: { gt: new Date() } };
    return { policy: waitlistPolicy(club.waitlistPolicy), serverNow: new Date().toISOString(),
      totalActive: await prisma.waitlistRequest.count({ where }),
      requests: await prisma.waitlistRequest.findMany({ where,
        orderBy: [{ startTime: 'asc' }, { createdAt: 'asc' }], take: 300,
        include: { user: { select: { firstName: true, lastName: true } }, heldReservation: { select: { id: true, status: true, totalPrice: true } } } }) };
  }
  async savePolicy(clubId: string, value: unknown) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('WAITLIST_INVALID');
    const normalized = waitlistPolicy(value);
    if (Object.keys(normalized).some(k => (value as Record<string, unknown>)[k] !== normalized[k as keyof WaitlistPolicy]))
      throw new Error('WAITLIST_INVALID');
    await prisma.club.update({ where: { id: clubId }, data: { waitlistPolicy: normalized as unknown as Prisma.InputJsonValue } });
    return normalized;
  }
}
export const waitlistService = new WaitlistService();

/** Retry queue advancement even if the release notification or process was interrupted. */
export async function processWaitlists() {
  const rows = await prisma.waitlistRequest.findMany({ where: { OR: [{ status: { in: activeStatuses } }, { opportunityKey: { not: null }, startTime: { gt: new Date() } }] }, distinct: ['clubId'], select: { clubId: true } });
  for (const row of rows) {
    await waitlistService.processClub(row.clubId);
    // Re-run the existing alerts after a priority ends. Their own deduplication remains authoritative.
    const released = await prisma.waitlistRequest.findMany({ where: { clubId: row.clubId,
      status: { in: ['AVAILABLE', 'EXPIRED', 'CANCELLED'] }, opportunityKey: { not: null }, startTime: { gt: new Date() },
    }, select: { matchId: true, offeredResourceId: true, startTime: true, endTime: true } });
    const { SlotAlertService } = await import('../alert/slotAlert.service');
    const { MatchAlertService } = await import('../alert/matchAlert.service');
    const slots = released.filter(r => !r.matchId && r.offeredResourceId).map(r => ({
      resourceId: r.offeredResourceId!, startTime: r.startTime, endTime: r.endTime,
    }));
    if (slots.length) await new SlotAlertService().notifyFreedSlots(row.clubId, slots);
    for (const id of new Set(released.map(r => r.matchId).filter((id): id is string => !!id)))
      await new MatchAlertService().matchAndNotify(id);
  }
  await prisma.waitlistOpportunity.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 100 * 86_400_000) } } });
}
