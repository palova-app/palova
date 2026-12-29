// Le filtre « Quand » de /parties : jour ET heure de DÉBUT d'une partie, dans le fuseau du
// CLUB. Module pur — aucune dépendance React, aucun accès horloge (le « aujourd'hui » du
// club arrive en paramètre, calculé par l'appelant depuis son état `now`, même précaution que
// `nextTodayOrTomorrow` de lib/match/openMatchReminder.ts : jamais `new Date()` au rendu).
//
// docs/superpowers/specs/2026-09-01-filtre-quand-parties-design.md
import { addDaysKey } from '@/lib/agenda/calendar';
import { localParts, isoWeekdayOf, hmLabel } from '@/lib/match/matchAlerts';
import { isSlotOffPeak } from '@/lib/caisse/caisse';
import { rangeChipLabel } from '@/lib/tournament/tournamentCalendar';
import type { OffPeakHours } from '@/lib/api';

export type DayPreset = 'today' | 'tomorrow' | 'thisWeek';
export type TimeOfDay = 'all' | 'morning' | 'afternoon' | 'evening' | 'offPeak' | 'peak';

export const DAY_PRESETS: { key: DayPreset; label: string }[] = [
  { key: 'today', label: "Aujourd'hui" },
  { key: 'tomorrow', label: 'Demain' },
  { key: 'thisWeek', label: 'Cette semaine' },
];

/** Tranches TOUJOURS offertes (elles partitionnent la journée). */
export const TIME_OF_DAY_OPTIONS: { key: TimeOfDay; label: string }[] = [
  { key: 'all', label: 'Toute la journée' },
  { key: 'morning', label: 'Matin' },
  { key: 'afternoon', label: 'Après-midi' },
  { key: 'evening', label: 'Soir' },
];

/** Offertes SEULEMENT si le club a réglé des heures creuses (`clubHasOffPeakHours`). */
export const OFF_PEAK_OPTIONS: { key: TimeOfDay; label: string }[] = [
  { key: 'offPeak', label: 'Creuses' },
  { key: 'peak', label: 'Pleines' },
];

/** Toutes les valeurs stockables — source UNIQUE, relue par lib/partiesFilterPrefs.ts. */
export const TIME_OF_DAY_VALUES: TimeOfDay[] = [...TIME_OF_DAY_OPTIONS, ...OFF_PEAK_OPTIONS].map((o) => o.key);

export interface WhenFilterState {
  dayPreset: DayPreset | null;
  dayFrom: string | null; // 'YYYY-MM-DD'
  dayTo: string | null;
  timeOfDay: TimeOfDay;
  hourFrom: string | null; // 'HH:mm' — avec hourTo, prime sur timeOfDay (même axe, même règle
                            // que dayFrom/dayTo face à dayPreset)
  hourTo: string | null;
}

export const WHEN_DEFAULT: WhenFilterState = {
  dayPreset: null, dayFrom: null, dayTo: null, timeOfDay: 'all', hourFrom: null, hourTo: null,
};

export function dayFilterActive(s: Pick<WhenFilterState, 'dayPreset' | 'dayFrom' | 'dayTo'>): boolean {
  return s.dayPreset != null || s.dayFrom != null || s.dayTo != null;
}

export function hourFilterActive(s: Pick<WhenFilterState, 'timeOfDay' | 'hourFrom' | 'hourTo'>): boolean {
  return s.timeOfDay !== 'all' || (s.hourFrom != null && s.hourTo != null);
}

/** Le club se sert-il des heures creuses ? Au moins une plage sur au moins un jour.
 *  ⚠️ Sans ça, un club qui n'utilise pas le système verrait deux options qui ne trient rien —
 *  même règle que la facette Sport sous 2 sports. */
export function clubHasOffPeakHours(off: OffPeakHours | null | undefined): boolean {
  if (!off) return false;
  return Object.values(off).some((ranges) => Array.isArray(ranges) && ranges.length > 0);
}

/**
 * Fenêtre de jours [from, to] (clés 'YYYY-MM-DD', bornes incluses ; to=null = pas de borne
 * haute). Une plage explicite prime sur le préréglage — même règle que `resolveDateWindow`
 * (lib/tournament/tournamentCalendar.ts). `null` = aucun filtre de jour (aucune borne).
 */
export function resolveDayRange(
  s: Pick<WhenFilterState, 'dayPreset' | 'dayFrom' | 'dayTo'>, todayKey: string,
): { from: string; to: string | null } | null {
  if (s.dayFrom || s.dayTo) return { from: s.dayFrom ?? todayKey, to: s.dayTo };
  switch (s.dayPreset) {
    case 'today': return { from: todayKey, to: todayKey };
    case 'tomorrow': { const t = addDaysKey(todayKey, 1); return { from: t, to: t }; }
    // Dimanche INCLUS, même définition que resolveDateWindow('thisWeek') : `7 - isoWeekdayOf`
    // vaut 0 quand aujourd'hui est déjà dimanche (isoWeekdayOf y renvoie 7, pas 0).
    case 'thisWeek': return { from: todayKey, to: addDaysKey(todayKey, 7 - isoWeekdayOf(todayKey)) };
    default: return null;
  }
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Fenêtre d'heures en minutes depuis minuit (bornes incluses) ; `null` = journée entière.
 * Une plage explicite (hourFrom/hourTo) prime sur `timeOfDay` — même axe, même règle que
 * `resolveDayRange`. Les trois tranches PARTITIONNENT la journée, sans trou ni chevauchement.
 *
 * ⚠️ Ne PAS recycler `TIME_PRESETS` de MatchAlertSheet/SlotAlertSheet (Matin 9h-12h,
 * Après-midi 14h-18h, Soir 18h-21h) : ce sont des FENÊTRES D'ALERTE, pas une partition — une
 * partie de 13h ou de 22h n'y tomberait dans AUCUNE tranche, et disparaîtrait de la liste
 * sans qu'aucun contrôle ne permette de le voir.
 */
export function resolveHourRange(
  s: Pick<WhenFilterState, 'timeOfDay' | 'hourFrom' | 'hourTo'>,
): { from: number; to: number } | null {
  if (s.hourFrom != null && s.hourTo != null) return { from: toMinutes(s.hourFrom), to: toMinutes(s.hourTo) };
  switch (s.timeOfDay) {
    case 'morning': return { from: 0, to: 12 * 60 - 1 };
    case 'afternoon': return { from: 12 * 60, to: 18 * 60 - 1 };
    case 'evening': return { from: 18 * 60, to: 24 * 60 - 1 };
    default: return null; // 'all'
  }
}

/**
 * La partie passe-t-elle le filtre « Quand » ? DEUX règles, volontairement différentes :
 *
 * - jour et tranche horaire : la partie est retenue si elle **COMMENCE** dans la fenêtre — sa
 *   durée n'entre pas en compte (règle des alertes, `alertCoversStart`). ⚠️ Ne pas revenir à
 *   une règle de contenance, abandonnée le 2026-08-09 : elle rendait muettes, en silence,
 *   toutes les alertes dont l'objet dépassait la fenêtre.
 * - Creuses / Pleines : la partie est creuse ssi **TOUTE SA DURÉE** l'est (`isSlotOffPeak`,
 *   miroir de `classifySlot`). ⚠️ Exception ASSUMÉE : c'est la règle du tarif facturé, du badge
 *   « heures creuses » et des quotas. Alignée sur « commence dans la fenêtre », une partie qui
 *   déborde en plein serait annoncée creuse et facturée pleine.
 *
 * Le nom dit « in », pas « startsIn », précisément parce que les deux règles coexistent.
 */
export function matchInWhen(
  match: { startTime: string; endTime: string },
  club: { timezone: string; offPeakHours: OffPeakHours | null },
  state: WhenFilterState,
  todayKey: string,
): boolean {
  const { date: day, hm } = localParts(match.startTime, club.timezone);
  const dayWin = resolveDayRange(state, todayKey);
  if (dayWin && (day < dayWin.from || (dayWin.to != null && day > dayWin.to))) return false;

  // Une plage custom prime sur tout le reste de l'axe heure (y compris creuses/pleines).
  const hourWin = resolveHourRange(state);
  if (hourWin) {
    const minutes = toMinutes(hm);
    return minutes >= hourWin.from && minutes <= hourWin.to;
  }
  if (state.timeOfDay === 'offPeak' || state.timeOfDay === 'peak') {
    const off = isSlotOffPeak(club.offPeakHours, match.startTime, match.endTime, club.timezone);
    return off === (state.timeOfDay === 'offPeak');
  }
  return true;
}

/** Libellé porté par la puce « Quand » une fois réglée ; `null` = rien de réglé (la puce
 *  affiche alors son nom). Jour et heure joints par un point médian : « Demain · Soir ».
 *  ⚠️ Tolérant à un `state` PARTIEL (préférence mémorisée d'une version antérieure, relue
 *  sans repli — cf. `loadPartiesFilterPref`) : une valeur de `dayPreset`/`timeOfDay` non
 *  reconnue est ignorée plutôt que de faire planter le rendu. */
export function whenChipLabel(state: WhenFilterState): string | null {
  const parts: string[] = [];
  const range = rangeChipLabel(state.dayFrom, state.dayTo);
  if (range) parts.push(range);
  else if (state.dayPreset) {
    const preset = DAY_PRESETS.find((p) => p.key === state.dayPreset);
    if (preset) parts.push(preset.label);
  }
  if (state.hourFrom != null && state.hourTo != null) parts.push(`${hmLabel(state.hourFrom)} → ${hmLabel(state.hourTo)}`);
  else if (state.timeOfDay !== 'all') {
    const option = [...TIME_OF_DAY_OPTIONS, ...OFF_PEAK_OPTIONS].find((o) => o.key === state.timeOfDay);
    if (option) parts.push(option.label);
  }
  return parts.length ? parts.join(' · ') : null;
}

/** Clé du jour courant du club, à partir d'un timestamp ms — jamais `new Date()` au rendu
 *  (même précaution que l'état `now` d'OpenMatches.tsx, posé en effet pour éviter tout
 *  mismatch d'hydratation). */
export function todayKeyFor(nowMs: number, tz: string): string {
  return localParts(new Date(nowMs).toISOString(), tz).date;
}
