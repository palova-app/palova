import { DateTime } from 'luxon';

/**
 * Plafond d'intervalles posés d'un seul geste. 5 courts × 40 jours est une faute de saisie,
 * pas une intention.
 * ⚠️ Ne borne QUE l'épreuve à date : la récurrence hebdo (lot 2) ne passe pas par ce module,
 * elle passe par `adminCreateSeries` et son propre plafond d'occurrences.
 */
export const MAX_BLOCKS = 200;

/** Garde-fou de boucle, indépendant de MAX_BLOCKS (qui compte jours × terrains). */
const MAX_DAYS = 366;

export interface BlockWindow {
  resourceId: string;
  startUtc: Date;
  endUtc: Date;
  /** Date locale du club, "YYYY-MM-DD" — sert au regroupement et au récap. */
  day: string;
}

export interface BlockWindowsInput {
  resourceIds: string[];
  startTime: Date;
  endTime: Date;
  fromHm: string;
  toHm: string;
  tz: string;
}

const HM_RE = /^(\d{2}):(\d{2})$/;

/**
 * Minutes depuis minuit d'une heure "HH:mm". « 24:00 » vaut 1440 (minuit du lendemain, même
 * convention que `dayBounds` des horaires d'ouverture). Lève VALIDATION_ERROR sinon.
 * Exportée : réutilisée par `durationBetween` (lot 2, séries de blocage récurrentes).
 */
export function minutesOf(hm: string): number {
  const m = HM_RE.exec(hm);
  if (!m) throw new Error('VALIDATION_ERROR');
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59) throw new Error('VALIDATION_ERROR');
  if (h === 24 && min !== 0) throw new Error('VALIDATION_ERROR');
  return h * 60 + min;
}

/**
 * Pose une heure "HH:mm" sur un jour local. « 24:00 » se résout par `plus({ days: 1 })` sur le
 * DÉBUT du jour — ⚠️ jamais `plus({ minutes: 1440 })` : un jour de changement d'heure ne fait
 * pas 1440 minutes.
 */
function atLocal(day: DateTime, hm: string): DateTime {
  const total = minutesOf(hm);
  if (total === 1440) return day.startOf('day').plus({ days: 1 });
  return day.startOf('day').set({ hour: Math.floor(total / 60), minute: total % 60, second: 0, millisecond: 0 });
}

/**
 * Dates locales du club couvertes par l'épreuve, **bornes incluses**. Lève VALIDATION_ERROR si
 * la fin précède le début ou si l'épreuve dépasse une année.
 */
export function hostDays(startTime: Date, endTime: Date, tz: string): string[] {
  const start = DateTime.fromJSDate(startTime, { zone: tz });
  const end = DateTime.fromJSDate(endTime, { zone: tz });
  if (!start.isValid || !end.isValid) throw new Error('VALIDATION_ERROR');
  if (end < start) throw new Error('VALIDATION_ERROR');

  const last = end.startOf('day');
  let cursor = start.startOf('day');
  const out: string[] = [];
  while (cursor <= last) {
    if (out.length >= MAX_DAYS) throw new Error('VALIDATION_ERROR');
    out.push(cursor.toISODate()!);
    cursor = cursor.plus({ days: 1 }); // ⚠️ jamais { hours: 24 } — voir le test « avance de printemps »
  }
  return out;
}

/**
 * Les intervalles à poser : un par jour de l'épreuve et par terrain, dans l'ordre jour croissant
 * puis ordre des `resourceIds` reçus. Aucun terrain = tableau vide (rien à poser, pas une erreur).
 */
export function blockWindows(input: BlockWindowsInput): BlockWindow[] {
  const { resourceIds, startTime, endTime, fromHm, toHm, tz } = input;
  // Valide les heures même sans terrain : une plage illisible est une faute quoi qu'il arrive.
  const from = minutesOf(fromHm);
  const to = minutesOf(toHm);
  // Couvre du même coup la plage qui traverserait minuit : la fin est posée sur le MÊME jour.
  if (to <= from) throw new Error('VALIDATION_ERROR');

  const days = hostDays(startTime, endTime, tz);
  if (days.length * resourceIds.length > MAX_BLOCKS) throw new Error('VALIDATION_ERROR');

  const out: BlockWindow[] = [];
  for (const day of days) {
    const base = DateTime.fromISO(day, { zone: tz });
    const startUtc = atLocal(base, fromHm).toUTC().toJSDate();
    const endUtc = atLocal(base, toHm).toUTC().toJSDate();
    for (const resourceId of resourceIds) out.push({ resourceId, startUtc, endUtc, day });
  }
  return out;
}

/**
 * Plage pré-remplie du formulaire : les heures locales de l'épreuve quand elles tiennent dans une
 * journée, sinon 09:00–18:00. C'est une aide à la saisie, jamais une règle — l'écran la laisse
 * toujours modifiable.
 */
export function defaultWindow(startTime: Date, endTime: Date | null, tz: string): { fromHm: string; toHm: string } {
  const fallback = { fromHm: '09:00', toHm: '18:00' };
  if (!endTime) return fallback;
  const s = DateTime.fromJSDate(startTime, { zone: tz });
  const e = DateTime.fromJSDate(endTime, { zone: tz });
  if (!s.isValid || !e.isValid) return fallback;
  const fromHm = s.toFormat('HH:mm');
  const toHm = e.toFormat('HH:mm');
  return toHm > fromHm ? { fromHm, toHm } : fallback;
}

/**
 * Durée en minutes d'une plage "HH:mm"→"HH:mm" — ce qu'il faut à une série de blocage
 * récurrente (pas de jours à énumérer, juste `toHm − fromHm`). Même validation que
 * `blockWindows` : « 24:00 » vaut minuit du lendemain, une fin qui ne suit pas le début
 * (bornes égales comprises) est refusée.
 */
export function durationBetween(fromHm: string, toHm: string): number {
  const from = minutesOf(fromHm);
  const to = minutesOf(toHm);
  if (to <= from) throw new Error('VALIDATION_ERROR');
  return to - from;
}
