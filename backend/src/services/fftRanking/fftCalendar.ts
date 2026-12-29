import { DateTime } from 'luxon';

const ZONE = 'Europe/Paris';

/**
 * Dates de publication du classement padel annoncées par la FFT.
 * ⚠️ C'est le registre qui fait foi : tant qu'un mois y figure, la règle du 1er mardi n'est
 * jamais consultée pour lui (un report ponctuel ne se devine pas).
 * Saison 2026-2027 fournie par Emil le 2026-09-29 — à recouper sur Ten'Up.
 * Nouvelle saison = une ligne par mois, aucun autre code à toucher.
 */
export const FFT_PUBLICATION_DATES: Readonly<Record<string, string>> = {
  '2025-07': '2025-07-01', '2025-08': '2025-08-05', '2025-09': '2025-09-02',
  '2025-10': '2025-10-07', '2025-11': '2025-11-04', '2025-12': '2025-12-02',
  '2026-01': '2026-01-06', '2026-02': '2026-02-03', '2026-03': '2026-03-03',
  '2026-04': '2026-04-07', '2026-05': '2026-05-05', '2026-06': '2026-06-02',
  '2026-07': '2026-07-07', '2026-08': '2026-08-04',
  '2026-09': '2026-09-01', '2026-10': '2026-10-06', '2026-11': '2026-11-03',
  '2026-12': '2026-12-01', '2027-01': '2027-01-05', '2027-02': '2027-02-02',
  '2027-03': '2027-03-02', '2027-04': '2027-04-06', '2027-05': '2027-05-04',
  '2027-06': '2027-06-01', '2027-07': '2027-07-06', '2027-08': '2027-08-03',
};

export type FftPublication = { month: string; date: string; official: boolean };

export function firstTuesday(month: string): string {
  let d = DateTime.fromISO(`${month}-01`, { zone: ZONE });
  while (d.weekday !== 2) d = d.plus({ days: 1 });
  return d.toISODate()!;
}

export function publicationFor(
  month: string,
  registry: Readonly<Record<string, string>> = FFT_PUBLICATION_DATES,
): FftPublication {
  const known = registry[month];
  return known ? { month, date: known, official: true } : { month, date: firstTuesday(month), official: false };
}

export function nextMonth(month: string): string {
  return DateTime.fromISO(`${month}-01`, { zone: ZONE }).plus({ months: 1 }).toFormat('yyyy-MM');
}

export function monthsBefore(month: string, n: number): string {
  return DateTime.fromISO(`${month}-01`, { zone: ZONE }).minus({ months: n }).toFormat('yyyy-MM');
}

export function nextFftPublication(afterMonth: string): FftPublication {
  return publicationFor(nextMonth(afterMonth));
}

export function monthOf(now: Date): string {
  return DateTime.fromJSDate(now).setZone(ZONE).toFormat('yyyy-MM');
}

/** Jours calendaires (Paris) écoulés depuis `dateIso` ; négatif avant. */
export function daysSince(dateIso: string, now: Date): number {
  const day = DateTime.fromISO(dateIso, { zone: ZONE }).startOf('day');
  const today = DateTime.fromJSDate(now).setZone(ZONE).startOf('day');
  return Math.round(today.diff(day, 'days').days);
}
