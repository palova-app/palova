/**
 * Helpers purs du tableau de bord club — aucun I/O, aucun React, aucune dépendance à
 * l'heure courante (elle est toujours passée en argument, pour que les tests la fixent).
 */
import { fmtAmount } from '@/lib/caisse/accounting';
// ⚠️ `import type` SEULEMENT : effacé à la compilation, donc ce module reste sans React à
// l'exécution — mais la forme de la variation n'est déclarée qu'à UN endroit, celui qui la rend.
import type { TileTrend } from '@/components/admin/stats/StatTile';

/**
 * Taux d'occupation du jour, en %, depuis les minutes brutes servies par le backend.
 *
 * ⚠️ Capacité nulle ⇒ `null`, jamais 0 : un club fermé ce jour-là (ou un terrain unique
 * désactivé) n'est pas « occupé à 0 % », il n'a rien mis en vente. Afficher 0 % ferait
 * croire à une journée ratée.
 *
 * ⚠️ La capacité vient du SERVEUR et n'est jamais recalculée ici : le miroir
 * `lib/booking/openingHours.ts` ignore le repli openHour/closeHour et rendrait 0 sur toute base
 * pas encore remplie par `backfillWeeklyHours`.
 */
export function occupancyPercent(
  soldMinutes: number | null | undefined,
  capacityMinutes: number | null | undefined,
): number | null {
  if (!capacityMinutes || capacityMinutes <= 0) return null;
  return Math.round((Math.max(0, soldMinutes ?? 0) / capacityMinutes) * 100);
}

/** Minutes rendues à l'oral : « 14 h », « 1 h 30 », « 45 min ». */
export function formatMinutes(total: number): string {
  const m = Math.max(0, Math.round(total));
  const h = Math.floor(m / 60);
  const reste = m % 60;
  if (h === 0) return `${reste} min`;
  if (reste === 0) return `${h} h`;
  return `${h} h ${String(reste).padStart(2, '0')}`;
}

/** « 1 pt » / « 3 pts » — un écart d'UN point d'occupation ne se met pas au pluriel. */
export const pointsUnit = (abs: number): string =>
  `${abs.toLocaleString('fr-FR')} ${abs === 1 ? 'pt' : 'pts'}`;

/**
 * Écart en euros, formaté comme les montants des tuiles.
 *
 * ⚠️ Passe par `fmtAmount`, la même porte que la valeur affichée juste au-dessus : sans ça
 * la tuile lit « 25 € » et son écart « −60,5 € », deux écritures de l'euro dans le même bloc.
 */
export const eurosUnit = (abs: number): string => fmtAmount(abs.toFixed(2));

/**
 * Écart avec le même jour de la semaine dernière — le repère sans lequel « 12 réservations »
 * ne veut rien dire. `null` quand la comparaison manque : la tuile reste alors muette
 * plutôt que d'annoncer un « +0 » qu'aucune mesure ne soutient.
 *
 * `formatValue` rend la valeur absolue (unité comprise) ; à défaut, elle est écrite en
 * français suivie de `unit`.
 */
export function deltaLabel(
  today: number | null | undefined,
  lastWeek: number | null | undefined,
  opts: { weekday: string; unit?: string; formatValue?: (abs: number) => string },
): string | null {
  if (today == null || lastWeek == null) return null;
  // Arrondi au centime : assez fin pour l'argent, sans effet sur des entiers.
  const brut = Math.round((today - lastWeek) * 100) / 100;
  if (brut === 0) return `identique à ${opts.weekday} dernier`;
  const signe = brut > 0 ? '+' : '−'; // U+2212, pas le trait d'union
  const abs = Math.abs(brut);
  const valeur = opts.formatValue ? opts.formatValue(abs) : `${abs.toLocaleString('fr-FR')}${opts.unit ?? ''}`;
  return `${signe}${valeur} vs ${opts.weekday} dernier`;
}

/**
 * Le même écart que `deltaLabel`, au format attendu par `StatTile` : la valeur SANS son
 * signe — la tuile pose la flèche, la couleur et le mot elle-même.
 *
 * ⚠️ `undefined`, et jamais un objet à zéro, quand il n'y a rien à comparer ou que l'écart
 * est nul : la tuile n'écrit alors rien. Un « +0 » se lirait comme une mesure.
 * ⚠️ `goodWhenUp` existe parce qu'une hausse n'est pas toujours une bonne nouvelle : le
 * reste dû qui monte doit se colorer comme une alerte, pas comme une performance.
 */
export function tileTrend(
  today: number | null | undefined,
  lastWeek: number | null | undefined,
  opts: { weekday: string; formatValue?: (abs: number) => string; goodWhenUp?: boolean },
): TileTrend | undefined {
  if (today == null || lastWeek == null) return undefined;
  // Arrondi au centime, comme `deltaLabel` : assez fin pour l'argent, sans effet sur des entiers.
  const brut = Math.round((today - lastWeek) * 100) / 100;
  if (brut === 0) return undefined;
  const abs = Math.abs(brut);
  return {
    value: opts.formatValue ? opts.formatValue(abs) : abs.toLocaleString('fr-FR'),
    up: brut > 0,
    since: `vs ${opts.weekday} dernier`,
    goodWhenUp: opts.goodWhenUp ?? true,
  };
}

/** Les prochaines réservations non annulées à partir de `now`, dans l'ordre. */
export function nextReservations<T extends { status: string; startTime: string }>(
  rows: T[],
  now: Date,
  limit = 3,
): T[] {
  const t = now.getTime();
  return rows
    .filter((r) => r.status !== 'CANCELLED' && new Date(r.startTime).getTime() >= t)
    .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())
    .slice(0, limit);
}

export interface ClosingSoonRow {
  id: string;
  name: string;
  status: string;
  registrationDeadline: string;
  maxTeams: number | null;
  confirmedCount: number;
}

/** Fenêtre de la file « clôtures imminentes », en heures. */
export const CLOSING_SOON_HOURS = 48;

/**
 * Tournois dont les inscriptions ferment sous 48 h alors qu'il reste des places : le seul
 * moment où le club peut encore relancer.
 *
 * ⚠️ Sans `maxTeams`, « places libres » n'a pas de sens — on ne peut pas dire qu'il en manque.
 */
export function closingSoon<T extends ClosingSoonRow>(rows: T[], now: Date): T[] {
  const t = now.getTime();
  const limite = t + CLOSING_SOON_HOURS * 3600_000;
  return rows.filter((r) => {
    if (r.status !== 'PUBLISHED') return false;
    if (r.maxTeams == null) return false;
    if (r.confirmedCount >= r.maxTeams) return false;
    const d = new Date(r.registrationDeadline).getTime();
    return d >= t && d <= limite;
  });
}
