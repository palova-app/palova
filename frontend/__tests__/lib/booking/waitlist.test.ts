import { requestStartInstant, requestLabel } from '../../../lib/booking/waitlist';
import type { WaitlistRequest } from '../../../lib/booking/waitlist';
describe('waitlist local times', () => {
  it('previews the club time independently of the device timezone', () => {
    expect(new Date(requestStartInstant('2026-10-16','19:00','Europe/Paris')!).toISOString()).toBe('2026-10-16T17:00:00.000Z');
    expect(new Date(requestStartInstant('2026-10-16','19:00','America/Montreal')!).toISOString()).toBe('2026-10-16T23:00:00.000Z');
  });
  it('refuses non-existent and ambiguous wall times at DST changes', () => {
    expect(requestStartInstant('2026-03-29','02:30','Europe/Paris')).toBeNull();
    expect(requestStartInstant('2026-10-25','02:30','Europe/Paris')).toBeNull();
  });
  it('shows expired priorities even before the next server refresh', () => {
    const r={status:'OFFERED',offerExpiresAt:'2026-10-16T12:00:00Z'} as WaitlistRequest;
    expect(requestLabel(r,Date.parse('2026-10-16T12:00:00Z'))).toBe('Priorité terminée');
  });
});
