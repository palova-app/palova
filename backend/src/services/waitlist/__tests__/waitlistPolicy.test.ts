import { automaticDeadline, canAutomaticallyBook, DEFAULT_WAITLIST_POLICY, offerDeadline, waitlistPolicy } from '../waitlistPolicy';
const policy = { ...DEFAULT_WAITLIST_POLICY, automaticEnabled: true };
const start = new Date('2026-10-16T17:00:00Z');
describe('Waitlist deadlines', () => {
  it('never enlarges a player consent when club rules become less strict', () => {
    expect(automaticDeadline(start, new Date('2026-10-16T10:00:00Z'), policy).toISOString()).toBe('2026-10-16T10:00:00.000Z');
  });
  it('applies a stricter club deadline', () => {
    expect(automaticDeadline(start, new Date('2026-10-16T16:00:00Z'), policy).toISOString()).toBe('2026-10-16T14:00:00.000Z');
  });
  it('stops automatic commitment at the exact cutoff and one hour before play', () => {
    const req = { startTime: start, automaticUntil: new Date('2026-10-16T14:00:00Z'), consentAt: new Date('2026-10-15T10:00:00Z'), maxPriceCents: 4800 };
    expect(canAutomaticallyBook(new Date('2026-10-16T13:59:59Z'), req, policy, 4800)).toBe(true);
    expect(canAutomaticallyBook(new Date('2026-10-16T14:00:00Z'), req, policy, 4800)).toBe(false);
    expect(canAutomaticallyBook(new Date('2026-10-16T16:00:00Z'), req, policy, 4800)).toBe(false);
    expect(canAutomaticallyBook(new Date('2026-10-16T13:00:00Z'), req, policy, 4801)).toBe(false);
    expect(canAutomaticallyBook(new Date('2026-10-16T13:00:00Z'), { ...req, consentAt: null }, policy, 100)).toBe(false);
  });
  it('does not reset the total priority budget for the next candidate', () => {
    const deadline = offerDeadline(new Date('2026-10-16T12:18:00Z'),start,new Date('2026-10-16T12:20:00Z'),policy);
    expect(deadline.toISOString()).toBe('2026-10-16T12:20:00.000Z');
  });
  it('ends exclusive offers when last-minute access opens', () => {
    expect(offerDeadline(new Date('2026-10-16T14:58:00Z'),start,new Date('2026-10-16T15:18:00Z'),policy).toISOString()).toBe('2026-10-16T15:00:00.000Z');
  });
  it('disables automatic by default and bounds invalid settings', () => {
    expect(waitlistPolicy(null)).toEqual(DEFAULT_WAITLIST_POLICY);
    expect(waitlistPolicy({ minNoticeHours: 0, offerMinutes: 999 }).minNoticeHours).toBe(3);
    expect(waitlistPolicy({ minNoticeHours: 0, offerMinutes: 999 }).offerMinutes).toBe(5);
  });
});
