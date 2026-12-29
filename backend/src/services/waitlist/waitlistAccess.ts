import { Prisma } from '@prisma/client';
import { canAutomaticallyBook, waitlistPolicy } from './waitlistPolicy';

export interface WaitlistHold {
  requestId: string;
  expiresAt: Date;
  opportunityKey: string;
}

/** Called inside the existing reservation transaction, never a second booking engine. */
export async function prepareWaitlistHold(tx: Prisma.TransactionClient, input: WaitlistHold,
  slot: { userId: string; resourceId: string; startTime: Date; endTime: Date; priceCents: number }) {
  await tx.$queryRawUnsafe('SELECT id FROM waitlist_requests WHERE id = $1 FOR UPDATE', input.requestId);
  const req = await tx.waitlistRequest.findUnique({ where: { id: input.requestId }, include: { club: true } });
  if (!req || req.userId !== slot.userId || req.matchId || !['WAITING', 'AVAILABLE'].includes(req.status)
    || req.startTime.getTime() !== slot.startTime.getTime() || req.endTime.getTime() !== slot.endTime.getTime()
    || (req.resourceIds.length > 0 && !req.resourceIds.includes(slot.resourceId))
    || input.expiresAt <= new Date() || !waitlistPolicy(req.club.waitlistPolicy).enabled) throw new Error('WAITLIST_CHANGED');
  if (req.maxPriceCents !== null && req.maxPriceCents < slot.priceCents) throw new Error('WAITLIST_PRICE_CHANGED');
  const busy = await tx.reservation.count({ where: {
    status: 'CONFIRMED', startTime: { lt: req.endTime }, endTime: { gt: req.startTime },
    OR: [{ userId: req.userId }, { participants: { some: { userId: req.userId } } }],
  } });
  if (busy) throw new Error('WAITLIST_SCHEDULE_CONFLICT');
  await tx.waitlistRequest.update({ where: { id: req.id }, data: {
    status: 'OFFERED', offerExpiresAt: input.expiresAt, offeredResourceId: slot.resourceId,
    opportunityKey: input.opportunityKey, lastError: null, notifiedAt: null,
  } });
}

/** The current consent and cutoff are read under lock at the actual commitment. */
export async function confirmWaitlistHold(tx: Prisma.TransactionClient,
  requestId: string, userId: string, priceCents: number, automatic: boolean) {
  await tx.$queryRawUnsafe('SELECT id FROM waitlist_requests WHERE id = $1 FOR UPDATE', requestId);
  const req = await tx.waitlistRequest.findUnique({ where: { id: requestId }, include: { club: true } });
  const now = new Date();
  if (!req || req.userId !== userId || req.status !== 'OFFERED' || !req.offerExpiresAt || req.offerExpiresAt <= now
    || req.startTime <= now) throw new Error('WAITLIST_OFFER_EXPIRED');
  const member = await tx.clubMembership.findUnique({ where: { userId_clubId: { userId, clubId: req.clubId } } });
  if (!member || member.status !== 'ACTIVE' || req.club.status !== 'ACTIVE') throw new Error('MEMBERSHIP_BLOCKED');
  if (automatic) {
    if (!canAutomaticallyBook(now, req, waitlistPolicy(req.club.waitlistPolicy), priceCents)) throw new Error('WAITLIST_AUTOMATIC_EXPIRED');
    if (req.club.requireOnlinePayment) throw new Error('ONLINE_PAYMENT_REQUIRED');
    if (req.club.requireCardFingerprint && req.club.stripeAccountId) {
      const card = await tx.clubStripeCustomer.findUnique({ where: { clubId_userId: { clubId: req.clubId, userId } } });
      if (!card?.defaultPaymentMethodId) throw new Error('CARD_FINGERPRINT_REQUIRED');
    }
  }
  const busy = await tx.reservation.count({ where: {
    status: 'CONFIRMED', startTime: { lt: req.endTime }, endTime: { gt: req.startTime },
    OR: [{ userId }, { participants: { some: { userId } } }],
  } });
  if (busy) throw new Error('WAITLIST_SCHEDULE_CONFLICT');
  await tx.waitlistRequest.update({ where: { id: req.id }, data: { status: 'CONFIRMED', activeKey: null } });
  await tx.waitlistRequest.updateMany({ where: {
    id: { not: req.id }, userId, status: { in: ['WAITING', 'AVAILABLE'] },
    startTime: { lt: req.endTime }, endTime: { gt: req.startTime },
  }, data: { status: 'CANCELLED', activeKey: null, lastError: 'ALTERNATIVE_CONFIRMED' } });
}

/** Covers direct join, organizer addition and staff addition. */
export async function assertMatchWaitlistAccess(tx: Prisma.TransactionClient, matchId: string,
  userId: string, capacity: number, occupied: number): Promise<void> {
  const otherOffers = await tx.waitlistRequest.count({ where: {
    matchId, userId: { not: userId }, status: 'OFFERED', offerExpiresAt: { gt: new Date() },
  } });
  if ((otherOffers ?? 0) > 0 && occupied + otherOffers >= capacity) throw new Error('WAITLIST_PRIORITY_RESERVED');
}
export async function completeMatchWaitlist(tx: Prisma.TransactionClient, matchId: string, userId: string): Promise<void> {
  await tx.waitlistRequest.updateMany({ where: {
    matchId, userId, status: { in: ['WAITING', 'OFFERED', 'AVAILABLE'] },
  }, data: { status: 'CONFIRMED', activeKey: null } });
}
