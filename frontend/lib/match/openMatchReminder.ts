// Rappel « vous jouez bientôt » de la page Parties.
//
// /parties est la surface de DÉCOUVERTE : elle ne liste plus mes propres parties (elles vivent
// dans Mon agenda). Sans rappel, ouvrir Parties à 18h pour une partie à 19h ne montrerait rien —
// la page mentirait par omission. Ce bandeau est la contrepartie minimale : une ligne, un lien.
//
// Helpers purs, aucune dépendance React.

import { dayKeyInTz, addDaysKey } from '../agenda/calendar';

export interface ReminderMatch {
  id: string;
  startTime: string;
  resourceName: string;
}

/**
 * Ma prochaine partie si elle a lieu aujourd'hui ou demain **dans le fuseau du club**, sinon null.
 *
 * La comparaison passe par les clés jour et non par `nowMs + 86_400_000` : au changement d'heure,
 * « demain » ne dure pas 24 h, et une partie à 23h30 tomberait du mauvais côté.
 */
export function nextTodayOrTomorrow<T extends ReminderMatch>(
  mine: T[],
  nowMs: number,
  tz: string,
): T | null {
  const today = dayKeyInTz(new Date(nowMs).toISOString(), tz);
  const tomorrow = addDaysKey(today, 1);

  let best: T | null = null;
  let bestAt = Infinity;
  for (const m of mine) {
    const at = new Date(m.startTime).getTime();
    if (!Number.isFinite(at) || at <= nowMs) continue;
    const key = dayKeyInTz(m.startTime, tz);
    if (key !== today && key !== tomorrow) continue;
    if (at < bestAt) { best = m; bestAt = at; }
  }
  return best;
}

/** « Vous jouez aujourd'hui à 19h00 · Court 2 » (le jour du match, pas celui du lecteur). */
export function reminderLabel(match: ReminderMatch, nowMs: number, tz: string): string {
  const today = dayKeyInTz(new Date(nowMs).toISOString(), tz);
  const when = dayKeyInTz(match.startTime, tz) === today ? "aujourd'hui" : 'demain';
  const hour = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: tz })
    .format(new Date(match.startTime))
    .replace(':', 'h');
  return `Vous jouez ${when} à ${hour} · ${match.resourceName}`;
}
