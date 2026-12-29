/**
 * Barème de points FFT — combien de points marque une paire selon la catégorie du
 * tournoi, sa place finale et le nombre de paires engagées.
 *
 * **Les chiffres sont dans `fftPointsTables.ts`**, relevés du document officiel
 * (« Guide de la compétition padel 2027 — CHAPITRE II. Classements, Barèmes &
 * Assimilations », MAJ juillet 2026) par un générateur qui refuse d'écrire si un
 * contrôle échoue.
 *
 * ⚠️ **Ne JAMAIS saisir ces nombres à la main.** Les sources publiques se contredisent
 * (deux d'entre elles ne s'accordaient même pas sur le découpage des tranches
 * d'effectif), et un J/A reporte ces points à la fédération. Le seul document qui fasse
 * foi est celui de la FFT.
 *
 * Deux modèles de barème cohabitent, et la même forme les couvre tous les deux :
 *  - **P25 → P250** : les points dépendent de la place ET du remplissage du tableau
 *    (sept tranches) ;
 *  - **P500 et au-dessus** : une seule colonne, l'effectif n'entre plus en compte, mais
 *    messieurs et dames n'ont pas la même profondeur de table.
 */
import { FFT_POINTS_TABLES } from './fftPointsTables';
import { CATEGORY_WINNER_POINTS, isTournamentCategory, type TournamentCategoryKey } from './tournamentCategory';

/** Genre au sens du barème — `ALL` = une seule table pour les trois. */
export type PointsGender = 'MEN' | 'WOMEN' | 'MIXED' | 'ALL';

export interface PointsRow {
  /** Bande de places, bornes comprises. « 5ᵉ – 8ᵉ » = `{ from: 5, to: 8 }`. */
  from: number;
  to: number;
  /**
   * Un nombre de points par tranche d'effectif, dans l'ordre de `brackets`.
   * `null` = cette place n'existe pas à cet effectif (un tableau de 8 n'a pas de 9ᵉ).
   */
  points: (number | null)[];
}

export interface PointsTable {
  /**
   * Borne HAUTE de chaque tranche d'effectif, croissante. La dernière vaut « et au-delà »
   * et s'écrit `Infinity`. Une table à une seule tranche (`[Infinity]`) est le modèle
   * P500+, où l'effectif n'entre pas en compte.
   */
  brackets: number[];
  rows: PointsRow[];
}

/**
 * Les tables en vigueur, par catégorie puis par genre. Une entrée `ALL` sert les trois
 * genres ; une entrée de genre précis l'emporte sur elle — c'est ce qui distingue les
 * tables dames et messieurs des P500 et P1000.
 *
 * ⚠️ Déclarée `let` et non `const` pour que les tests puissent poser une table d'essai.
 * En production elle n'est jamais réaffectée.
 */
export let POINTS_TABLES: Partial<
  Record<TournamentCategoryKey, Partial<Record<PointsGender, PointsTable>>>
> = FFT_POINTS_TABLES;

/** Réservé aux TESTS : remplace les tables, et rend de quoi les remettre. */
export function _setPointsTables(next: typeof POINTS_TABLES): () => void {
  const previous = POINTS_TABLES;
  POINTS_TABLES = next;
  return () => { POINTS_TABLES = previous; };
}

/** Index de la tranche d'effectif, ou -1 si l'effectif est sous la première borne. */
function bracketIndex(brackets: number[], teamCount: number): number {
  for (let i = 0; i < brackets.length; i++) if (teamCount <= brackets[i]) return i;
  return -1;
}

/**
 * Points marqués par la paire classée `rank`, ou `null` si le barème ne permet pas de
 * répondre (table absente, place hors bande, effectif hors tranches).
 *
 * `null` n'est PAS zéro : c'est « je ne sais pas », et l'écran doit le traiter comme
 * une absence, jamais comme une paire repartie bredouille.
 */
export function fftPoints(
  category: string,
  gender: string,
  teamCount: number,
  rank: number,
): number | null {
  if (!isTournamentCategory(category)) return null;
  if (!Number.isInteger(rank) || rank < 1) return null;
  if (!Number.isInteger(teamCount) || teamCount < 1) return null;

  const byGender = POINTS_TABLES[category];
  if (!byGender) return null;
  const table = byGender[gender as PointsGender] ?? byGender.ALL;
  if (!table) return null;

  const col = bracketIndex(table.brackets, teamCount);
  if (col < 0) return null;

  const row = table.rows.find((r) => rank >= r.from && rank <= r.to);
  if (!row) return null;
  return row.points[col] ?? null;
}

/**
 * Points du vainqueur — la seule valeur du barème qui se lit sans table, puisque la
 * catégorie porte son nom (un P250 donne 250 points). Sert d'aide à l'écran tant que
 * les tables ne sont pas remplies.
 */
export function winnerPoints(category: string): number | null {
  return isTournamentCategory(category) ? CATEGORY_WINNER_POINTS[category] : null;
}

/** Vrai si le barème complet est disponible pour ce tournoi (donc la colonne s'affiche). */
export function hasPointsTable(category: string, gender: string): boolean {
  if (!isTournamentCategory(category)) return false;
  const byGender = POINTS_TABLES[category];
  return byGender != null && (byGender[gender as PointsGender] ?? byGender.ALL) != null;
}
