/**
 * Miroir CLIENT du module pur `backend/src/services/reservation/openingHours.ts` : mêmes règles de parsing
 * et même convention de jours (weekday Luxon, 1 = lundi … 7 = dimanche).
 *
 * ⚠️ Le client ne décide de rien — le serveur reste seul juge de ce qui est réservable. Ce
 * module ne sert qu'à saisir et à afficher.
 */

export interface DayRange { open: string; close: string }
export type WeeklyHours = Record<number, DayRange>;

export const DAYS: { day: number; label: string; short: string }[] = [
  { day: 1, label: 'Lundi',    short: 'Lun' },
  { day: 2, label: 'Mardi',    short: 'Mar' },
  { day: 3, label: 'Mercredi', short: 'Mer' },
  { day: 4, label: 'Jeudi',    short: 'Jeu' },
  { day: 5, label: 'Vendredi', short: 'Ven' },
  { day: 6, label: 'Samedi',   short: 'Sam' },
  { day: 7, label: 'Dimanche', short: 'Dim' },
];

export function dayLabel(day: number): string {
  return DAYS.find((d) => d.day === day)?.label ?? '';
}

/** « HH:mm » → minutes depuis minuit (0..1440), ou null. Recopie exacte du serveur. */
export function parseHm(v: unknown): number | null {
  if (typeof v !== 'string') return null;
  const m = /^([0-9]{2}):([0-9]{2})$/.exec(v);
  if (!m) return null;
  const min = Number(m[2]);
  if (min > 59) return null;
  const total = Number(m[1]) * 60 + min;
  return total > 1440 ? null : total;
}

/** Minutes depuis minuit → « HH:mm » (1440 → « 24:00 »). */
export function formatHm(totalMin: number): string {
  return `${String(Math.floor(totalMin / 60)).padStart(2, '0')}:${String(totalMin % 60).padStart(2, '0')}`;
}

/**
 * Horaires effectifs d'un terrain — recopie EXACTE du serveur : tout ou rien, jamais une
 * fusion jour par jour. Un terrain détaché déclare sa semaine entière.
 */
export function effectiveWeeklyHours(
  clubHours: WeeklyHours | null | undefined,
  resourceHours: WeeklyHours | null | undefined,
): WeeklyHours {
  if (resourceHours && Object.keys(resourceHours).length > 0) return resourceHours;
  return clubHours ?? {};
}

/** Étale une paire d'heures entières (ancien modèle) sur les sept jours — recopie du serveur. */
export function weeklyFromLegacy(openHour: number, closeHour: number): WeeklyHours {
  const range: DayRange = { open: formatHm(openHour * 60), close: formatHm(closeHour * 60) };
  const weekly: WeeklyHours = {};
  for (let d = 1; d <= 7; d++) weekly[d] = { ...range };
  return weekly;
}

/**
 * Semaine réellement appliquée par le serveur, repli compris — miroir de `resolveWeeklyHours`.
 *
 * ⚠️ Sans ce repli, l'admin lit « Fermé toute la semaine » pendant que la grille vend des
 * créneaux : une base migrée mais pas encore remplie (ou un club neuf, dont aucun chemin de
 * création ne pose d'horaires) a une semaine vide, que le serveur remplace par les heures
 * entières historiques du terrain.
 */
export function resolveWeeklyHours(
  clubHours: WeeklyHours | null | undefined,
  resourceHours: WeeklyHours | null | undefined,
  legacy: { openHour: number; closeHour: number },
): WeeklyHours {
  const weekly = effectiveWeeklyHours(clubHours, resourceHours);
  if (Object.keys(weekly).length > 0) return weekly;
  return weeklyFromLegacy(legacy.openHour, legacy.closeHour);
}

/** Bornes du jour en minutes, ou null si fermé — recopie EXACTE du serveur. */
export function dayHours(weekly: WeeklyHours, weekday: number): { openMin: number; closeMin: number } | null {
  const range = weekly?.[weekday];
  if (!range) return null;
  const openMin = parseHm(range.open);
  const closeMin = parseHm(range.close);
  if (openMin == null || closeMin == null || openMin >= closeMin) return null;
  return { openMin, closeMin };
}

/** Résumé d'une semaine, jours consécutifs identiques regroupés : « Lun-Ven 07:00-23:00 · … ». */
export function weeklySummary(weekly: WeeklyHours | null): string {
  const w = weekly ?? {};
  const textFor = (day: number) => {
    const r = w[day];
    return r ? `${r.open}-${r.close}` : 'fermé';
  };
  if (DAYS.every((d) => textFor(d.day) === 'fermé')) return 'Fermé toute la semaine';

  const groups: { from: number; to: number; text: string }[] = [];
  for (const { day } of DAYS) {
    const text = textFor(day);
    const last = groups[groups.length - 1];
    if (last && last.text === text && last.to === day - 1) last.to = day;
    else groups.push({ from: day, to: day, text });
  }

  return groups
    .map((g) => {
      const from = DAYS.find((d) => d.day === g.from)!.short;
      const to = DAYS.find((d) => d.day === g.to)!.short;
      return `${g.from === g.to ? from : `${from}-${to}`} ${g.text}`;
    })
    .join(' · ');
}
