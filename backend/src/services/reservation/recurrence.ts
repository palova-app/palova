import { DateTime } from 'luxon';

export const MAX_OCCURRENCES = 60;

export interface ExclusionPeriod {
  start: string; // "YYYY-MM-DD", inclus
  end: string;   // "YYYY-MM-DD", inclus, >= start (date isolée : start === end)
}

export interface SeriesSchedule {
  weekday: number;     // 1–7 (Luxon, 1=lundi)
  startLocal: string;  // "HH:mm"
  durationMin: number;
  startDate: string;   // "YYYY-MM-DD"
  endDate: string;      // "YYYY-MM-DD" (incluse)
  tz: string;
  excludedPeriods?: ExclusionPeriod[];
}

export interface Occurrence {
  startUtc: Date;
  endUtc: Date;
}

/**
 * À quel rythme la série revient.
 * ⚠️ `BIWEEKLY` compte les semaines depuis celle de `startDate`, pas depuis le lundi de
 * l'année : « une semaine sur deux » se lit toujours par rapport à la première séance.
 */
export type SeriesFreq = 'DAILY' | 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY';

/**
 * Jusqu'où la série va : une DATE, ou un NOMBRE de séances.
 * ⚠️ En `COUNT`, les dates exclues ou décochées ne consomment PAS le compte — « 12 séances »
 * veut dire douze séances réellement jouées, pas douze cases du calendrier dont trois vides.
 * C'est la même règle que le plafond, qui ignore déjà les exclusions.
 */
export type SeriesEnd =
  | { mode: 'DATE'; date: string }
  | { mode: 'COUNT'; count: number };

export interface SeriesPlan {
  freq: SeriesFreq;
  /** 1–7 (Luxon). Requis en WEEKLY/BIWEEKLY, ignoré en DAILY et MONTHLY. */
  weekdays?: number[];
  startLocal: string;  // "HH:mm"
  durationMin: number;
  startDate: string;   // "YYYY-MM-DD"
  end: SeriesEnd;
  tz: string;
  excludedPeriods?: ExclusionPeriod[];
  /** Dates locales décochées à la main dans l'aperçu — sautées comme une exclusion. */
  skipDates?: string[];
}

export interface SeriesOccurrencesResult {
  occurrences: Occurrence[];
  /** Dates locales sautées (exclusion OU décochage) — ne comptent ni dans le plafond ni dans `COUNT`. */
  excludedDates: string[];
}

export interface WeeklyOccurrencesResult {
  occurrences: Occurrence[];
  /** Dates locales "YYYY-MM-DD" sautées à cause d'excludedPeriods — ne comptent pas dans MAX_OCCURRENCES. */
  excludedDates: string[];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Lève VALIDATION_ERROR si la période a un format de date invalide, une date calendaire invalide, ou end < start. */
export function assertValidExclusionPeriod(p: ExclusionPeriod): void {
  if (!DATE_RE.test(p.start) || !DATE_RE.test(p.end)) throw new Error('VALIDATION_ERROR');
  if (!DateTime.fromISO(p.start).isValid || !DateTime.fromISO(p.end).isValid) throw new Error('VALIDATION_ERROR');
  if (p.end < p.start) throw new Error('VALIDATION_ERROR');
}

function isExcluded(dateISO: string, periods: ExclusionPeriod[]): boolean {
  return periods.some((p) => dateISO >= p.start && dateISO <= p.end);
}

/**
 * Toutes les occurrences hebdomadaires d'une série, en UTC. L'heure est appliquée
 * EN LOCAL pour chaque date (donc stable à travers les changements d'heure / DST).
 * Les dates tombant dans `excludedPeriods` sont sautées et ne comptent PAS dans le
 * plafond MAX_OCCURRENCES (exclure des semaines ne doit jamais forcer à raccourcir
 * la série). Lance VALIDATION_ERROR (entrées invalides, période invalide, ou
 * intervalle vide une fois les exclusions appliquées) ou SERIES_TOO_LONG.
 */
/**
 * Les DATES LOCALES candidates d'un plan, dans l'ordre chronologique, en flux paresseux.
 * Séparée du reste pour qu'une fréquence neuve n'ait à toucher que cette fonction.
 *
 * ⚠️ `plus({ months: 1 })` de Luxon borne DÉJÀ au dernier jour du mois (31 janvier + 1 mois =
 * 28 février) : ne pas réécrire un `addMonths` à la main, il en existe déjà un pour les
 * abonnements et un troisième calcul dériverait.
 * ⚠️ `plus({ days: 7 })`, jamais `plus({ hours: 168 })` — un jour de changement d'heure ne fait
 * pas 24 h, c'est la règle de `dayBounds` des horaires d'ouverture.
 */
function* candidateDates(plan: SeriesPlan, startDay: DateTime): Generator<DateTime> {
  const days = [...new Set(plan.weekdays ?? [])].sort((a, b) => a - b);

  if (plan.freq === 'DAILY') {
    for (let d = startDay; ; d = d.plus({ days: 1 })) yield d;
  }
  if (plan.freq === 'MONTHLY') {
    for (let i = 0; ; i++) yield startDay.plus({ months: i });
  }
  // WEEKLY / BIWEEKLY : on avance semaine par semaine depuis le LUNDI de la semaine du départ,
  // et on rend les jours cochés dans l'ordre — sinon « lundi + mercredi » sortirait mercredi
  // avant lundi dès la deuxième semaine.
  const step = plan.freq === 'BIWEEKLY' ? 14 : 7;
  for (let monday = startDay.startOf('week'); ; monday = monday.plus({ days: step })) {
    for (const wd of days) {
      const d = monday.plus({ days: wd - 1 });
      if (d >= startDay) yield d;
    }
  }
}

/**
 * Les occurrences d'une série, quelle que soit sa fréquence. Moteur UNIQUE : `weeklyOccurrences`
 * n'en est plus qu'un cas particulier, pour que les deux ne puissent pas diverger.
 *
 * Lève `VALIDATION_ERROR` (entrées invalides, ou aucune occurrence une fois les exclusions
 * appliquées) et `SERIES_TOO_LONG` (au-delà de `MAX_OCCURRENCES`).
 */
export function seriesOccurrences(plan: SeriesPlan): SeriesOccurrencesResult {
  const m = /^(\d{2}):(\d{2})$/.exec(plan.startLocal);
  if (!m) throw new Error('VALIDATION_ERROR');
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour > 23 || minute > 59) throw new Error('VALIDATION_ERROR');
  if (!Number.isInteger(plan.durationMin) || plan.durationMin <= 0) throw new Error('VALIDATION_ERROR');

  const needsWeekdays = plan.freq === 'WEEKLY' || plan.freq === 'BIWEEKLY';
  const days = [...new Set(plan.weekdays ?? [])];
  if (needsWeekdays) {
    if (days.length === 0) throw new Error('VALIDATION_ERROR');
    if (days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) throw new Error('VALIDATION_ERROR');
  }

  const excludedPeriods = plan.excludedPeriods ?? [];
  excludedPeriods.forEach(assertValidExclusionPeriod);
  const skip = new Set(plan.skipDates ?? []);

  const startDay = DateTime.fromISO(plan.startDate, { zone: plan.tz }).startOf('day');
  if (!startDay.isValid) throw new Error('VALIDATION_ERROR');

  let endDay: DateTime | null = null;
  let wanted = Infinity;
  if (plan.end.mode === 'DATE') {
    endDay = DateTime.fromISO(plan.end.date, { zone: plan.tz }).startOf('day');
    if (!endDay.isValid || endDay < startDay) throw new Error('VALIDATION_ERROR');
  } else {
    if (!Number.isInteger(plan.end.count) || plan.end.count < 1) throw new Error('VALIDATION_ERROR');
    if (plan.end.count > MAX_OCCURRENCES) throw new Error('SERIES_TOO_LONG');
    wanted = plan.end.count;
  }

  const out: Occurrence[] = [];
  const excludedDates: string[] = [];
  let iterations = 0;
  /**
   * Combien de dates candidates on accepte d'EXAMINER — borne indépendante du plafond
   * d'occurrences, car les dates exclues n'y comptent pas.
   * ⚠️ Trois fois le plafond, pas dix : à dix, un « 12 séances » assorti d'une exclusion large
   * partait chercher ses dates QUATRE ANS plus loin et créait des réservations en 2030, sans
   * qu'un mot le signale. Au-delà de trois fois, la série est majoritairement exclue — c'est
   * une saisie fautive, pas une intention. Une série légitime reste très en dessous : un
   * trimestre scolaire, vacances comprises, examine une quarantaine de dates.
   */
  const MAX_ITERATIONS = MAX_OCCURRENCES * 3;

  for (const cursor of candidateDates(plan, startDay)) {
    if (endDay && cursor > endDay) break;
    if (out.length >= wanted) break;
    iterations++;
    if (iterations > MAX_ITERATIONS) {
      // En mode DATE, dépasser la borne d'itérations veut dire « série trop longue ». En mode
      // COUNT, ça veut dire qu'on n'atteindra jamais le compte : c'est la même impasse.
      throw new Error('SERIES_TOO_LONG');
    }
    const dateISO = cursor.toISODate()!;
    if (skip.has(dateISO) || isExcluded(dateISO, excludedPeriods)) {
      excludedDates.push(dateISO);
      continue;
    }
    const start = cursor.set({ hour, minute, second: 0, millisecond: 0 });
    out.push({
      startUtc: start.toUTC().toJSDate(),
      endUtc: start.plus({ minutes: plan.durationMin }).toUTC().toJSDate(),
    });
    if (out.length > MAX_OCCURRENCES) throw new Error('SERIES_TOO_LONG');
  }

  if (out.length === 0) throw new Error('VALIDATION_ERROR');
  return { occurrences: out, excludedDates };
}

/**
 * Le cas hebdomadaire à un seul jour — la forme historique, conservée pour ses appelants
 * (`adminCreateSeries`, les séries de blocage d'une épreuve). Elle DÉLÈGUE : deux moteurs de
 * récurrence finiraient par ne plus dire la même chose.
 */
export function weeklyOccurrences(s: SeriesSchedule): WeeklyOccurrencesResult {
  if (!Number.isInteger(s.weekday) || s.weekday < 1 || s.weekday > 7) throw new Error('VALIDATION_ERROR');
  return seriesOccurrences({
    freq: 'WEEKLY',
    weekdays: [s.weekday],
    startLocal: s.startLocal,
    durationMin: s.durationMin,
    startDate: s.startDate,
    end: { mode: 'DATE', date: s.endDate },
    tz: s.tz,
    excludedPeriods: s.excludedPeriods,
  });
}
