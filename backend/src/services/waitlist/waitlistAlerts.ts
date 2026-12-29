import { prisma } from '../../db/prisma';
import { HOLD_TTL_SECONDS } from '../reservation/holdWindow';
import type { FreedSlot } from '../alert/slotAlert.service';
/** Lazy import avoids a cycle through ReservationService -> alerts -> waitlist. */
export async function advanceSlotWaitlists(clubId: string, slots: FreedSlot[]): Promise<FreedSlot[]> {
  const pending = await prisma.waitlistRequest.count({ where: { clubId, OR: [
    { status: { in: ['WAITING', 'OFFERED', 'AVAILABLE'] } },
    { opportunityKey: { not: null }, startTime: { gt: new Date() } },
  ] } });
  if (!pending) return slots;
  const { waitlistService } = await import('./waitlist.service');
  await waitlistService.processClub(clubId);
  const free: FreedSlot[] = [];
  for (const slot of slots) {
    const busy = await prisma.reservation.findMany({ where: { resourceId: slot.resourceId,
      startTime: { lt: slot.endTime }, endTime: { gt: slot.startTime },
      OR: [{ status: 'CONFIRMED' }, { status: 'PENDING', createdAt: { gt: new Date(Date.now() - HOLD_TTL_SECONDS * 1000) } }],
    }, select: { startTime: true, endTime: true }, orderBy: { startTime: 'asc' } });
    // A release may span a whole day. Keep the free intervals around a priority,
    // so the existing alert grid can still announce every remaining bookable cell.
    let cursor = slot.startTime.getTime();
    for (const occupied of busy) {
      const from = Math.max(cursor, occupied.startTime.getTime());
      const to = Math.min(slot.endTime.getTime(), occupied.endTime.getTime());
      if (from > cursor) free.push({ ...slot, startTime: new Date(cursor), endTime: new Date(from) });
      cursor = Math.max(cursor, to);
    }
    if (cursor < slot.endTime.getTime()) free.push({ ...slot, startTime: new Date(cursor) });
  }
  return free;
}
export async function advanceMatchWaitlist(matchId: string): Promise<boolean> {
  const request = await prisma.waitlistRequest.findFirst({ where: { matchId, status: { in: ['WAITING', 'OFFERED', 'AVAILABLE'] } }, select: { clubId: true } });
  if (!request) return false;
  const { waitlistService } = await import('./waitlist.service');
  await waitlistService.processClub(request.clubId);
  return (await prisma.waitlistRequest.count({ where: { matchId, status: 'OFFERED', offerExpiresAt: { gt: new Date() } } })) > 0;
}
