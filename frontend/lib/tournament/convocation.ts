/**
 * Convocation d'une paire : l'heure de son premier match, telle qu'on l'a ANNONCÉE.
 * ⚠️ Miroir de `ARRIVAL_MARGIN_MIN` (backend/src/services/tournamentDraw/convocations.ts), gardé
 * aligné par `__tests__/lib/tournament/convocation.test.ts` : le mail et la page disent pareil.
 */
export const ARRIVAL_MARGIN_MIN = 10;

const dayKey = (d: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

/** Ce qu'affiche le bloc du joueur, à l'heure du CLUB. `null` = le jour est passé. */
export function convocationInfo(iso: string, timeZone: string, now: Date): { heure: string; jour: string; dans: string } | null {
  const at = new Date(iso);
  const days = Math.round((Date.parse(dayKey(at, timeZone)) - Date.parse(dayKey(now, timeZone))) / 86_400_000);
  if (days < 0) return null;
  const heure = new Intl.DateTimeFormat('fr-FR', { timeZone, hour: '2-digit', minute: '2-digit' }).format(at).replace(':', 'h');
  const jour = new Intl.DateTimeFormat('fr-FR', { timeZone, weekday: 'long', day: 'numeric', month: 'long' }).format(at);
  return { heure, jour, dans: days === 0 ? 'Aujourd’hui' : `J-${days}` };
}

/** « 2026-12-23T18:00 » (déjà à l'heure du club) → « 18h00 ». */
export const localHour = (local: string): string => local.slice(11, 16).replace(':', 'h');
