/**
 * « Vous venez toujours ? » — la question posée aux paires avant le tournoi.
 * ⚠️ Miroir de `PARTICIPATION_WINDOWS` (backend/src/jobs/reminders.job.ts), gardé aligné par
 * `__tests__/lib/tournament/participation.test.ts` : le mail et la page s'ouvrent le même jour.
 */
export const PARTICIPATION_ASK_DAYS = 6;

export type ParticipationAnswer = 'CONFIRMED' | 'DECLINED';

/** Faut-il montrer la question ? Une réponse donnée reste visible, et modifiable, jusqu'au début. */
export function participationOpen(o: {
  startTime: string; ask?: boolean | null; answer?: ParticipationAnswer | null; now: Date;
}): boolean {
  const left = new Date(o.startTime).getTime() - o.now.getTime();
  if (left <= 0) return false;
  return o.answer != null || (o.ask !== false && left <= PARTICIPATION_ASK_DAYS * 86_400_000);
}
