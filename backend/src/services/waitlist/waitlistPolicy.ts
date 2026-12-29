export interface WaitlistPolicy {
  enabled: boolean; automaticEnabled: boolean; minNoticeHours: number;
  offerMinutes: number; priorityMinutes: number; lastMinuteHours: number;
}
export const DEFAULT_WAITLIST_POLICY: WaitlistPolicy = {
  enabled: true, automaticEnabled: false, minNoticeHours: 3,
  offerMinutes: 5, priorityMinutes: 20, lastMinuteHours: 2,
};
export function waitlistPolicy(value: unknown): WaitlistPolicy {
  const v = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const number = (key: keyof WaitlistPolicy, min: number, max: number) =>
    typeof v[key] === 'number' && Number.isFinite(v[key]) && (v[key] as number) >= min && (v[key] as number) <= max
      ? v[key] as number : DEFAULT_WAITLIST_POLICY[key] as number;
  return {
    enabled: typeof v.enabled === 'boolean' ? v.enabled : true,
    automaticEnabled: v.automaticEnabled === true,
    minNoticeHours: number('minNoticeHours', 3, 48), offerMinutes: number('offerMinutes', 1, 5),
    priorityMinutes: number('priorityMinutes', 1, 20), lastMinuteHours: number('lastMinuteHours', 1, 6),
  };
}
export function automaticDeadline(start: Date, requested: Date, policy: WaitlistPolicy): Date {
  return new Date(Math.min(requested.getTime(), start.getTime() - policy.minNoticeHours * 3_600_000));
}
export function offerDeadline(now: Date, start: Date, budget: Date, policy: WaitlistPolicy): Date {
  return new Date(Math.min(now.getTime() + policy.offerMinutes * 60_000,
    budget.getTime(), start.getTime() - policy.lastMinuteHours * 3_600_000));
}
export function canAutomaticallyBook(now: Date, request: { automaticUntil: Date | null; consentAt: Date | null; startTime: Date; maxPriceCents: number | null },
  policy: WaitlistPolicy, priceCents: number): boolean {
  return policy.enabled && policy.automaticEnabled && request.automaticUntil !== null && request.consentAt !== null
    && now < automaticDeadline(request.startTime, request.automaticUntil, policy)
    && request.maxPriceCents !== null && priceCents <= request.maxPriceCents;
}
