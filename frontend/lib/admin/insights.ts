/**
 * Types du DTO d'insights et helpers purs d'affichage.
 *
 * ⚠️ **Aucune mesure ne se recalcule ici.** Les taux, les minutes et les montants arrivent
 * prêts du serveur : le miroir client d'`openingHours` ignore le repli `openHour`/`closeHour`
 * de `resolveWeeklyHours` et rendrait zéro minute ouvrable sur toute base pas encore remplie
 * par `backfillWeeklyHours` — c'est-à-dire la production. Ce module ne fait que NOMMER.
 */

export interface InsightCell { weekday: number; hour: number; openMin: number; soldMin: number }

export interface InsightWindow { fromIso: string; toIso: string; cells: InsightCell[] }

export interface InsightGap {
  weekday: number;
  fromHour: number;
  /** Exclusif. */
  toHour: number;
  rate: number;
  unsoldCentsPerWeek: number;
}

export interface OccupancyPayload {
  fromHour: number;
  toHour: number;
  timezone: string;
  past: InsightWindow;
  future: InsightWindow;
  gaps: InsightGap[];
}

export interface ChurnedMember {
  userId: string;
  firstName: string;
  lastName: string;
  visits: number;
  lastMs: number;
  ratePerMonth: number;
  perMonthCents: number;
}

export interface MembersPayload {
  /** Le club n'a pas assez de recul : on ne nomme personne. */
  young: boolean;
  churned: ChurnedMember[];
  /** Habitués perdus de vue depuis plus de quatre mois — comptés, jamais listés. */
  lostCount: number;
  newThisMonth: number;
  /** Le chiffre de la FACTURATION Palova, jamais un recalcul. */
  activeMembers90d: number;
  playedByMonth: Array<{ key: string; label: string; players: number }>;
  subscriptions: { activeCount: number; monthlyRevenueCents: number; expiringSoonCount: number };
  /** `null` quand rien n'a été réservé : « 0 % » se lirait comme une performance. */
  cancelRate: number | null;
  noShowCount: number;
}

export interface RevenuePayload {
  byMonth: Array<{ key: string; label: string; cents: number }>;
  /** Rendue par le SERVEUR : la tuile et la ligne de repère du graphe portent la même valeur. */
  averageCents: number;
  outstanding: { under30Cents: number; under90Cents: number; over90Cents: number; totalCents: number };
  subscriptionMonthlyCents: number;
}

/** 1 = lundi … 7 = dimanche — convention Luxon, la même que `weeklyHours` et `offPeakHours`. */
const WEEKDAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'] as const;

export function weekdayName(weekday: number): string {
  return WEEKDAYS[weekday - 1] ?? '';
}

/**
 * Taux d'une case, ou `null` si rien n'était ouvert.
 * ⚠️ `null` et `0` ne sont PAS la même chose : fermé n'est pas vide.
 */
export function cellRate(c: InsightCell): number | null {
  if (c.openMin <= 0) return null;
  return Math.round((c.soldMin / c.openMin) * 1000) / 1000;
}

/**
 * Occupation moyenne de la fenêtre, ou `null` si rien n'était ouvert.
 *
 * ⚠️ Pondérée par les MINUTES ouvrables, jamais par le nombre de cases : une case où trois
 * terrains sont ouverts pèse trois fois plus qu'une case à un seul terrain.
 * ⚠️ Les cases fermées ne comptent d'aucun côté — un club fermé le dimanche ne doit pas voir
 * sa moyenne plonger à cause de ses jours de fermeture.
 *
 * C'est une DÉCOMPOSITION des cases servies, pas un total concurrent : le serveur ne rend
 * aucune moyenne de fenêtre, il n'y a donc rien qui puisse diverger.
 */
export function windowRate(cells: readonly InsightCell[]): number | null {
  let open = 0, sold = 0;
  for (const c of cells) {
    if (c.openMin <= 0) continue;
    open += c.openMin;
    sold += c.soldMin;
  }
  if (open <= 0) return null;
  return Math.round((sold / open) * 1000) / 1000;
}

/** « mardi 14h–16h ». Le jour est en toutes lettres : la carte a la place. */
export function gapLabel(g: InsightGap): string {
  return `${weekdayName(g.weekday)} ${g.fromHour}h–${g.toHour}h`;
}

/**
 * Prochaine occurrence d'un jour de semaine, en ISO — la date que le Planning ouvrira.
 *
 * ⚠️ Depuis le jour lui-même, on renvoie à la semaine SUIVANTE : le creux d'aujourd'hui est
 * déjà en partie passé, et ouvrir le planning sur des heures qu'on ne peut plus vendre serait
 * un faux geste.
 */
export function nextDateForWeekday(weekday: number, now: Date): string {
  const d = new Date(now.getTime());
  const actuel = ((d.getDay() + 6) % 7) + 1; // 1 = lundi, comme Luxon
  const delta = ((weekday - actuel + 7) % 7) || 7;
  d.setDate(d.getDate() + delta);
  const mois = String(d.getMonth() + 1).padStart(2, '0');
  const jour = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mois}-${jour}`;
}
