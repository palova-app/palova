import { DateTime } from 'luxon';

/**
 * Horaires d'ouverture par jour de la semaine — module PUR (aucun I/O).
 *
 * Seule autorité sur « à quelle heure ce terrain ouvre-t-il ce jour-là ». Consommé par les
 * DEUX grilles jumelles : `buildSlotsForHours` (availability.service, LECTURE — ce qui s'affiche)
 * et `slotGridError` (slotGrid, ÉCRITURE — ce qui est réservable). Les deux doivent rester
 * d'accord : ce qui n'est pas affiché ne doit pas être réservable, et réciproquement.
 *
 * Clé = weekday Luxon (1 = lundi … 7 = dimanche), MÊME convention que `Club.offPeakHours`
 * (cf. pricing.ts). Ne pas en introduire une seconde.
 *
 * ⚠️ Les heures sont MURALES et locales au club. Aucune fonction de ce module ne connaît de
 * fuseau : elles rendent des minutes depuis minuit, et c'est l'appelant qui les pose sur une
 * journée locale (cf. `dayBounds`).
 */

/** Bornes d'un jour, en heure murale « HH:mm ». `close` peut valoir « 24:00 ». */
export interface DayRange { open: string; close: string }

/** Horaires d'une semaine. Jour ABSENT = fermé toute la journée. */
export type WeeklyHours = Record<number, DayRange>;

/** « HH:mm » → minutes depuis minuit (0..1440), ou null si ce n'est pas une heure murale. */
export function parseHm(v: unknown): number | null {
  if (typeof v !== 'string') return null;
  const m = /^([0-9]{2}):([0-9]{2})$/.exec(v);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (min > 59) return null;
  const total = h * 60 + min;
  if (total > 1440) return null; // 24:00 = fin de journée, rien au-delà
  return total;
}

/** Minutes depuis minuit → « HH:mm » (1440 → « 24:00 »). */
export function formatHm(totalMin: number): string {
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Horaires effectifs d'un terrain : les siens s'il en a, sinon ceux du club.
 *
 * ⚠️ Tout ou rien, JAMAIS une fusion jour par jour. Un terrain détaché déclare sa semaine
 * entière : s'il ne déclare que le lundi, il est fermé les six autres jours. Fusionner
 * rouvrirait en douce des jours que le club a réglés et que le terrain a volontairement omis.
 */
export function effectiveWeeklyHours(
  clubHours: WeeklyHours | null | undefined,
  resourceHours: WeeklyHours | null | undefined,
): WeeklyHours {
  if (resourceHours && Object.keys(resourceHours).length > 0) return resourceHours;
  return clubHours ?? {};
}

/**
 * Horaires effectifs, avec repli sur les heures entières historiques du terrain quand
 * PERSONNE n'a rien réglé — ni le club, ni le terrain.
 *
 * ⚠️ C'est le filet de sécurité du déploiement : la migration ajoute `weekly_hours` VIDE et le
 * remplissage est un script à part (`scripts/backfillWeeklyHours.ts`). Sans ce repli, tout
 * environnement migré mais pas encore rempli — et tout club créé depuis — ferme ses sept jours
 * d'un coup : plus un seul créneau affiché ni réservable, sans que rien ne l'explique.
 *
 * ⚠️ Il ne se déclenche QUE sur la semaine totalement vide. Un club qui ferme le dimanche a
 * bien une semaine réglée : reboucher ses trous rouvrirait un jour qu'il a fermé exprès.
 *
 * C'est un filet, pas une source : le remplissage reste à jouer sur chaque base, pour que
 * l'écran des réglages montre la même chose que la grille.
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

/**
 * Bornes du jour demandé, en minutes depuis minuit — ou `null` si le terrain est fermé
 * ce jour-là (jour absent, ou bornes incohérentes : on préfère fermer que d'inventer).
 */
export function dayHours(
  weekly: WeeklyHours,
  weekday: number,
): { openMin: number; closeMin: number } | null {
  const range = weekly?.[weekday];
  if (!range) return null;
  const openMin = parseHm(range.open);
  const closeMin = parseHm(range.close);
  if (openMin == null || closeMin == null) return null;
  if (openMin >= closeMin) return null;
  return { openMin, closeMin };
}

/**
 * Pose les bornes d'un jour sur une journée locale réelle.
 *
 * ⚠️ `closeMin === 1440` (« 24:00 ») est le minuit SUIVANT, obtenu par `plus({ days: 1 })`,
 * jamais par `plus({ minutes: 1440 })` : un jour de changement d'heure ne fait pas 1440
 * minutes, et l'addition en minutes déraperait d'une heure.
 */
export function dayBounds(
  dayStartLocal: DateTime,
  hours: { openMin: number; closeMin: number } | null,
): { open: DateTime; close: DateTime } | null {
  if (!hours) return null;
  const open = dayStartLocal.set({
    hour: Math.floor(hours.openMin / 60),
    minute: hours.openMin % 60,
    second: 0,
    millisecond: 0,
  });
  const close = hours.closeMin === 1440
    ? dayStartLocal.plus({ days: 1 }).startOf('day')
    : dayStartLocal.set({
        hour: Math.floor(hours.closeMin / 60),
        minute: hours.closeMin % 60,
        second: 0,
        millisecond: 0,
      });
  if (!open.isValid || !close.isValid) return null;
  return { open, close };
}

/** Bornes (heures pleines) de la grille de repères d'une feuille d'alerte. */
export interface AlertHourBounds { open: number; close: number }

/** Repli quand aucun horaire n'est exploitable — la grille historique. */
export const DEFAULT_ALERT_BOUNDS: AlertHourBounds = { open: 8, close: 23 };

/** Un créneau ne peut pas COMMENCER à 24:00 : le serveur refuse cette heure murale. */
const MAX_ALERT_HOUR = 23;

/**
 * Bornes de la grille de repères qu'une feuille d'alerte doit proposer : union des semaines
 * EFFECTIVES passées en argument (une par terrain, déjà résolues par `resolveWeeklyHours`).
 *
 * ⚠️ Les feuilles proposaient une grille figée 8h–23h, sans rapport avec le club. Un club
 * ouvert à 7h ne pouvait viser AUCUN de ses créneaux de 7h : la feuille pré-remplissait
 * « 8h → 9h », l'alerte se créait et restait MUETTE — même classe de silence que la règle de
 * contenance abandonnée le 2026-08-09 (la fenêtre était juste, mais on ne pouvait pas la viser).
 *
 * ⚠️ La dérivation vit ICI, pas côté client : lui ne connaît ni les horaires propres à un
 * terrain détaché, ni le repli sur les heures entières historiques — sur une base migrée mais
 * pas encore remplie (`scripts/backfillWeeklyHours.ts`), un calcul client serait inerte.
 *
 * ⚠️ Union, jamais intersection : le terrain le plus largement ouvert doit rester visable,
 * sinon on rouvre le trou d'un cran.
 */
export function alertHourBounds(weeks: WeeklyHours[]): AlertHourBounds {
  const span = unionSpanMinutes(weeks);
  if (!span) return DEFAULT_ALERT_BOUNDS;

  // Ouverture arrondie vers le BAS, fermeture vers le HAUT : une ouverture à 7h30 doit rester
  // visée par la bande 7h→8h. Toujours deux repères au moins, sinon la grille n'a plus de sens.
  const open = Math.min(MAX_ALERT_HOUR - 1, Math.max(0, Math.floor(span.minOpen / 60)));
  const close = Math.min(MAX_ALERT_HOUR, Math.max(open + 1, Math.ceil(span.maxClose / 60)));
  return { open, close };
}

/**
 * Bornes de la carte d'occupation du tableau de bord : union des semaines EFFECTIVES, comme
 * `alertHourBounds`, **mais sans son plafond à 23h**.
 *
 * ⚠️ **Les deux répondent à des questions différentes, ne pas les fusionner.**
 * `alertHourBounds` borne des heures de DÉBUT (« à quelle heure un créneau peut-il
 * commencer ? »), et 24:00 n'en est pas une. Ici on borne des PLAGES à DESSINER : plafonner à
 * 23h ferait disparaître de la carte la dernière heure d'un club ouvert jusqu'à minuit —
 * une heure entière de capacité invisible, sans que rien ne l'explique.
 */
export function gridHourBounds(weeks: WeeklyHours[]): AlertHourBounds {
  const span = unionSpanMinutes(weeks);
  if (!span) return DEFAULT_ALERT_BOUNDS;
  const open = Math.min(23, Math.max(0, Math.floor(span.minOpen / 60)));
  const close = Math.min(24, Math.max(open + 1, Math.ceil(span.maxClose / 60)));
  return { open, close };
}

/** Union des ouvertures/fermetures de plusieurs semaines, en minutes depuis minuit. */
function unionSpanMinutes(weeks: WeeklyHours[]): { minOpen: number; maxClose: number } | null {
  let minOpen: number | null = null;
  let maxClose: number | null = null;
  for (const weekly of weeks) {
    for (let day = 1; day <= 7; day++) {
      const h = dayHours(weekly, day);
      if (!h) continue;
      minOpen = minOpen == null ? h.openMin : Math.min(minOpen, h.openMin);
      maxClose = maxClose == null ? h.closeMin : Math.max(maxClose, h.closeMin);
    }
  }
  if (minOpen == null || maxClose == null) return null;
  return { minOpen, maxClose };
}

/** Étale une paire d'heures entières (ancien modèle) sur les sept jours. */
export function weeklyFromLegacy(openHour: number, closeHour: number): WeeklyHours {
  const range: DayRange = { open: formatHm(openHour * 60), close: formatHm(closeHour * 60) };
  const weekly: WeeklyHours = {};
  for (let d = 1; d <= 7; d++) weekly[d] = { ...range };
  return weekly;
}

/**
 * Défaut club retenu à la migration : la paire d'heures la plus répandue parmi les terrains.
 *
 * ⚠️ Les ex æquo sont départagés EXPLICITEMENT — ouverture la plus tôt, puis fermeture la plus
 * tard. Sans règle, deux terrains en 8h-22h et deux en 9h-21h donneraient un résultat dépendant
 * de l'ordre de lecture, donc une migration qui ne rejoue pas à l'identique. Le choix est sans
 * conséquence sur les horaires réels : les terrains qui sortent du défaut sont détachés avec
 * les leurs.
 */
export function pickClubDefaultHours(
  resources: Array<{ openHour: number; closeHour: number }>,
): { openHour: number; closeHour: number } {
  if (resources.length === 0) return { openHour: 8, closeHour: 22 };

  const counts = new Map<string, { openHour: number; closeHour: number; n: number }>();
  for (const r of resources) {
    const key = `${r.openHour}-${r.closeHour}`;
    const hit = counts.get(key);
    if (hit) hit.n++;
    else counts.set(key, { openHour: r.openHour, closeHour: r.closeHour, n: 1 });
  }

  const best = [...counts.values()].sort(
    (a, b) => b.n - a.n || a.openHour - b.openHour || b.closeHour - a.closeHour,
  )[0]!;
  return { openHour: best.openHour, closeHour: best.closeHour };
}

/**
 * Valide et normalise ce qui arrive du client. Rend `null` (rien de réglé / hérite) ou une
 * semaine propre. Lève `VALIDATION_ERROR`.
 *
 * ⚠️ Un jour à `null` est SUPPRIMÉ, pas conservé : « fermé » se dit par l'absence, et une
 * seule représentation du fermé évite que deux formes du même état divergent.
 */
export function validateWeeklyHoursInput(raw: unknown): WeeklyHours | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('VALIDATION_ERROR');

  const out: WeeklyHours = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const day = Number(key);
    if (!Number.isInteger(day) || day < 1 || day > 7) throw new Error('VALIDATION_ERROR');
    if (value === null || value === undefined) continue; // jour fermé → absent
    if (typeof value !== 'object') throw new Error('VALIDATION_ERROR');

    const { open, close } = value as { open?: unknown; close?: unknown };
    const openMin = parseHm(open);
    const closeMin = parseHm(close);
    if (openMin == null || closeMin == null || openMin >= closeMin) throw new Error('VALIDATION_ERROR');
    out[day] = { open: formatHm(openMin), close: formatHm(closeMin) };
  }
  return Object.keys(out).length > 0 ? out : null;
}
