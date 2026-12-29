import { DateTime } from 'luxon';
import { dayBounds, dayHours, type WeeklyHours } from '../reservation/openingHours';
import { slotPriceCents, type OffPeakHours } from '../caisse/pricing';

/**
 * La grille jour × heure du tableau de bord — module PUR (luxon seul, aucun I/O, aucune
 * horloge implicite : la fenêtre observée est toujours passée en argument).
 *
 * ⚠️ **En MINUTES, jamais en créneaux.** Le pas varie par terrain et la durée par sport, et
 * un terrain bloqué toute la journée compterait pour un seul créneau. C'est déjà la règle de
 * la tuile Occupation du tableau de bord : les deux doivent s'accorder.
 *
 * ⚠️ **Capacité nulle = case FERMÉE, jamais « 0 % ».** C'est `cellRate` qui porte la
 * distinction, par un `null` : un club fermé le dimanche n'a pas raté son dimanche.
 *
 * ⚠️ **Les bornes passent par `dayBounds`**, la seule autorité du code sur « quand ce terrain
 * est-il ouvert ce jour-là » : elle traite « 24:00 » par `plus({ days: 1 })` et pose les
 * heures au CADRAN (`set({ hour })`). Une addition de minutes déraperait d'une heure les
 * jours de changement d'heure.
 */

export interface GridResource {
  id: string;
  /** Horaires EFFECTIFS, déjà résolus club/terrain (cf. `resolveWeeklyHours`). */
  weeklyHours: WeeklyHours;
  priceCents: number;
  offPeakCents: number | null;
  /** Durées vendues sur ce terrain, en minutes (`ClubSport.durationsMin`). */
  durationsMin: number[];
}

/** Une journée de la fenêtre observée. `weekday` suit Luxon : 1 = lundi … 7 = dimanche. */
export interface GridDay { isoDate: string; weekday: number }

export interface GridBooking { resourceId: string; startMs: number; endMs: number }

export interface GridCell { weekday: number; hour: number; openMin: number; soldMin: number }

export interface OccupancyGrid {
  fromHour: number;
  /** Exclusif. */
  toHour: number;
  cells: GridCell[];
  /** Journées observées par jour de semaine — sert à ramener l'argent à la semaine. */
  daysByWeekday: Record<number, number>;
}

const overlapMs = (aStart: number, aEnd: number, bStart: number, bEnd: number): number =>
  Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));

/**
 * Bornes d'une case horaire sur une journée locale — même convention que `dayBounds`.
 * `hour === 24` est le minuit SUIVANT, jamais « minuit + 1440 minutes ».
 */
const cellEdge = (dayStart: DateTime, hour: number): DateTime =>
  hour >= 24
    ? dayStart.plus({ days: 1 }).startOf('day')
    : dayStart.set({ hour, minute: 0, second: 0, millisecond: 0 });

export function buildOccupancyGrid(p: {
  resources: readonly GridResource[];
  bookings: readonly GridBooking[];
  days: readonly GridDay[];
  fromHour: number;
  toHour: number;
  timezone: string;
}): OccupancyGrid {
  const key = (weekday: number, hour: number) => `${weekday}:${hour}`;
  const cells = new Map<string, GridCell>();
  const daysByWeekday: Record<number, number> = {};

  for (let weekday = 1; weekday <= 7; weekday++) {
    for (let hour = p.fromHour; hour < p.toHour; hour++) {
      cells.set(key(weekday, hour), { weekday, hour, openMin: 0, soldMin: 0 });
    }
  }

  const parTerrain = new Map<string, GridBooking[]>();
  for (const b of p.bookings) {
    const liste = parTerrain.get(b.resourceId);
    if (liste) liste.push(b); else parTerrain.set(b.resourceId, [b]);
  }

  for (const day of p.days) {
    const dayStart = DateTime.fromISO(day.isoDate, { zone: p.timezone }).startOf('day');
    if (!dayStart.isValid) continue;
    daysByWeekday[day.weekday] = (daysByWeekday[day.weekday] ?? 0) + 1;

    // Les bornes d'ouverture du jour, une fois par terrain — pas une fois par case.
    const ouvertures = p.resources.map((r) => ({
      id: r.id,
      bornes: dayBounds(dayStart, dayHours(r.weeklyHours, day.weekday)),
    }));

    for (let hour = p.fromHour; hour < p.toHour; hour++) {
      const cellStart = cellEdge(dayStart, hour).toMillis();
      const cellEnd = cellEdge(dayStart, hour + 1).toMillis();
      const cell = cells.get(key(day.weekday, hour));
      if (!cell || !Number.isFinite(cellStart) || !Number.isFinite(cellEnd)) continue;

      for (const o of ouvertures) {
        // Jour absent = FERMÉ : l'absence est la seule représentation du fermé.
        if (!o.bornes) continue;
        const openMs = overlapMs(cellStart, cellEnd, o.bornes.open.toMillis(), o.bornes.close.toMillis());
        if (openMs <= 0) continue;
        cell.openMin += Math.round(openMs / 60_000);

        let soldMs = 0;
        for (const b of parTerrain.get(o.id) ?? []) {
          soldMs += overlapMs(cellStart, cellEnd, b.startMs, b.endMs);
        }
        // ⚠️ Plafonné aux minutes OUVRABLES de CE terrain sur CETTE case : le comptoir peut
        // poser un créneau hors horaires, et la case passerait au-dessus de 100 %.
        cell.soldMin += Math.round(Math.min(soldMs, openMs) / 60_000);
      }
    }
  }

  return { fromHour: p.fromHour, toHour: p.toHour, cells: [...cells.values()], daysByWeekday };
}

/**
 * Taux d'occupation d'une case, ou `null` si rien n'était ouvert.
 * ⚠️ `null` et `0` ne sont PAS la même chose : fermé n'est pas vide.
 */
export function cellRate(c: GridCell): number | null {
  if (c.openMin <= 0) return null;
  return c.soldMin / c.openMin;
}

// ─────────────────────────── Les creux ───────────────────────────

export interface Gap {
  weekday: number;
  fromHour: number;
  /** Exclusif. */
  toHour: number;
  /** 0..1, pondéré par les minutes ouvrables de la plage. */
  rate: number;
  /** Manque à gagner hebdomadaire, au tarif NOMINAL (promotions non comprises). */
  unsoldCentsPerWeek: number;
}

export interface GapPricing {
  timezone: string;
  offPeakHours: OffPeakHours | null;
  resources: readonly GridResource[];
  limit?: number;
}

/**
 * Les pires creux, agrégés en plages contiguës d'un même jour.
 *
 * ⚠️ **Classés par ARGENT, jamais par taux.** Onze pour cent sur une heure creuse à 12 €
 * pèse moins que quarante-cinq pour cent le samedi soir à 30 € : trier par taux enverrait le
 * gérant travailler le creux qui rapporte le moins.
 *
 * ⚠️ **Le seuil est la moyenne DU CLUB**, pas une constante : un club à 80 % et un club à
 * 30 % n'ont pas les mêmes trous. Un club entièrement vide a une moyenne nulle — d'où la
 * seconde branche, sans laquelle la carte ne montrerait aucun creux au moment précis où tout
 * en est un.
 *
 * ⚠️ Le montant est au **tarif nominal** : l'écran le dit (« au tarif affiché »).
 */
export function rankGaps(grid: OccupancyGrid, p: GapPricing): Gap[] {
  const ouvertes = grid.cells.filter((c) => c.openMin > 0);
  if (ouvertes.length === 0 || p.resources.length === 0) return [];

  const totalOpen = ouvertes.reduce((s, c) => s + c.openMin, 0);
  const totalSold = ouvertes.reduce((s, c) => s + c.soldMin, 0);
  const moyenne = totalOpen > 0 ? totalSold / totalOpen : 0;
  const creuse = (c: GridCell) => {
    if (c.openMin <= 0) return false;
    const taux = c.soldMin / c.openMin;
    return taux === 0 || taux < moyenne;
  };

  const durees = p.resources.flatMap((r) => r.durationsMin).filter((d) => Number.isInteger(d) && d > 0);
  if (durees.length === 0) return [];
  const dureeMin = Math.min(...durees);

  const gaps: Gap[] = [];
  for (let weekday = 1; weekday <= 7; weekday++) {
    const duJour = grid.cells.filter((c) => c.weekday === weekday).sort((a, b) => a.hour - b.hour);
    // Une semaine par occurrence de ce jour : c'est la grille elle-même qui les a comptées,
    // plutôt qu'un paramètre `weeks` à part qui pourrait la contredire.
    const semaines = Math.max(1, grid.daysByWeekday[weekday] ?? 1);

    let courante: GridCell[] = [];
    const fermer = () => {
      if (courante.length > 0) {
        const gap = toGap(worstWindow(courante), weekday, semaines, durees, dureeMin, p);
        if (gap) gaps.push(gap);
      }
      courante = [];
    };
    for (const c of duJour) {
      if (!creuse(c)) { fermer(); continue; }
      if (courante.length > 0 && c.hour !== courante[courante.length - 1].hour + 1) fermer();
      courante.push(c);
    }
    fermer();
  }

  return gaps.sort((a, b) => b.unsoldCentsPerWeek - a.unsoldCentsPerWeek).slice(0, p.limit ?? 3);
}

/**
 * Un creux est une plage sur laquelle on peut AGIR — y poser un cours, une animation, une
 * promotion —, pas un constat de journée.
 */
export const MAX_GAP_HOURS = 4;

/**
 * La pire fenêtre de `MAX_GAP_HOURS` heures d'une plage trop longue.
 *
 * ⚠️ Sur un club peu rempli — ou neuf —, TOUTES les heures passent sous la moyenne : la
 * fusion contiguë avalait la journée entière et rendait « jeudi 8h–17h · 4 317 €/semaine ».
 * Vrai, inutile, et trois journées à 50 € d'écart ne font pas un classement. Constaté à
 * l'écran sur le décor de démo (5 % d'occupation) le 2026-09-13 — c'est le genre de défaut
 * qu'aucun test ne montre tant qu'on n'a pas regardé.
 *
 * ⚠️ On garde la fenêtre au plus BAS taux, pas la première : c'est celle qu'il faut travailler.
 */
function worstWindow(cells: readonly GridCell[]): readonly GridCell[] {
  if (cells.length <= MAX_GAP_HOURS) return cells;
  let meilleure = cells.slice(0, MAX_GAP_HOURS);
  let pireTaux = Number.POSITIVE_INFINITY;
  for (let i = 0; i + MAX_GAP_HOURS <= cells.length; i++) {
    const fenetre = cells.slice(i, i + MAX_GAP_HOURS);
    const open = fenetre.reduce((s, c) => s + c.openMin, 0);
    if (open <= 0) continue;
    const taux = fenetre.reduce((s, c) => s + c.soldMin, 0) / open;
    if (taux < pireTaux) { pireTaux = taux; meilleure = fenetre; }
  }
  return meilleure;
}

function toGap(
  cells: readonly GridCell[],
  weekday: number,
  semaines: number,
  durees: readonly number[],
  dureeMin: number,
  p: GapPricing,
): Gap | null {
  const fromHour = cells[0].hour;
  const toHour = cells[cells.length - 1].hour + 1;
  const openMin = cells.reduce((s, c) => s + c.openMin, 0);
  const soldMin = cells.reduce((s, c) => s + c.soldMin, 0);
  const libreMin = Math.max(0, openMin - soldMin);
  // ⚠️ Un trou plus court que la plus courte durée vendue n'est pas vendable.
  if (libreMin < dureeMin) return null;

  const spanMin = (toHour - fromHour) * 60;
  // ⚠️ La durée retenue est la plus LONGUE que le club vende et qui tienne dans la plage :
  // une réservation ordinaire ressort ainsi à l'identique, et le montant reste prudent.
  const candidates = durees.filter((d) => d <= spanMin);
  if (candidates.length === 0) return null;
  const duree = Math.max(...candidates);

  const nbCreneaux = Math.floor(libreMin / duree);
  if (nbCreneaux <= 0) return null;

  return {
    weekday, fromHour, toHour,
    rate: openMin > 0 ? soldMin / openMin : 0,
    unsoldCentsPerWeek: Math.round((nbCreneaux * meanSlotPriceCents(weekday, fromHour, spanMin, duree, p)) / semaines),
  };
}

/**
 * Tarif moyen des créneaux qui peuvent DÉMARRER dans la plage.
 *
 * ⚠️ On échantillonne les départs qui tiennent DANS la plage, jamais `n` départs successifs :
 * les minutes libres sont réparties sur plusieurs terrains et plusieurs semaines, et marcher
 * `n × durée` depuis l'heure de début sortirait de la journée (29 créneaux de 90 min font
 * 43 heures) pour aller tarifer des heures que la plage ne contient pas.
 *
 * ⚠️ Moyenne sur les terrains : avec un seul tarif — le cas ordinaire — elle est exacte.
 * Un club aux tarifs très inégaux obtient une estimation, ce que l'écran annonce.
 */
function meanSlotPriceCents(
  weekday: number, fromHour: number, spanMin: number, duree: number, p: GapPricing,
): number {
  const jour = referenceDay(weekday, p.timezone);
  const departs: number[] = [];
  for (let offset = 0; offset + duree <= spanMin; offset += duree) departs.push(offset);
  if (departs.length === 0) departs.push(0);

  let total = 0;
  for (const offset of departs) {
    const debut = jour.plus({ hours: fromHour, minutes: offset });
    const fin = debut.plus({ minutes: duree });
    for (const r of p.resources) {
      total += slotPriceCents(p.offPeakHours, debut.toJSDate(), fin.toJSDate(), p.timezone, r.priceCents, r.offPeakCents);
    }
  }
  return Math.round(total / (departs.length * p.resources.length));
}

/** Une date portant ce jour de semaine, pour dater les créneaux au tarif (2026-09-07 = lundi). */
function referenceDay(weekday: number, timezone: string): DateTime {
  return DateTime.fromISO('2026-09-07', { zone: timezone }).startOf('day').plus({ days: weekday - 1 });
}
