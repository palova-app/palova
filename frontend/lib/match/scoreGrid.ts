// Modèle pur de la grille de score de la feuille de saisie (MatchResultModal).
// La grille = 6 cases : index = set*2 + team (team 0 = Éq.1, team 1 = Éq.2). Une case null
// est « pas encore saisie » (à distinguer d'un 0 réel). Aucune dépendance React.
import type { SetScore } from './match';
import { MAX_GAMES_PER_SET, MAX_LAST_SET_POINTS, MIN_GAMES_TO_WIN_SET, MIN_MATCH_SETS, validSets } from './match';

export type Cell = number | null;
export type Grid = [Cell, Cell, Cell, Cell, Cell, Cell];

export function emptyGrid(): Grid {
  return [null, null, null, null, null, null];
}

/** Valeur la plus haute proposée par le pavé sur la manche décisive (au-delà, c'est exceptionnel). */
const DECIDER_KEYPAD_MAX = 12;
/**
 * Chiffres d'une manche ORDINAIRE. ⚠️ DÉRIVÉ de `MAX_GAMES_PER_SET`, jamais recopié : ce tableau
 * était un littéral `[0..7]` que rien ne reliait au plafond, et il est resté à 7 pendant que la
 * règle bougeait. Le pavé est le TROISIÈME porteur de la règle de score.
 */
const SET_KEYS = Array.from({ length: MAX_GAMES_PER_SET + 1 }, (_, i) => i);

/**
 * Plafond de la case active : celui de la manche DÉCISIVE, ou celui d'une manche ordinaire.
 *
 * ⚠️ « Manche décisive » se décide comme dans les DEUX validateurs : la dernière manche ENTAMÉE,
 * jamais la 3e ligne de la grille. Le pavé regardait la position de la case (`cursor === 4 || 5`)
 * là où `validateMatchSets` et `validSets` regardent `i === sets.length - 1` — un décisif en
 * 2e manche était donc refusé par le pavé alors que le serveur l'acceptait (corrigé le 2026-08-10).
 *
 * ⚠️ La 1re manche est EXCLUE : depuis que la règle exige 2 ou 3 manches (2026-08-12), elle ne
 * peut plus jamais être la dernière du tableau soumis. Sans ce `set >= 1`, le pavé proposait 10
 * sur S1 et « Enregistrer » restait gris sans explication.
 */
export function cellCeiling(cursor: number, grid: Grid): number {
  if (cursor < 0 || cursor > 5) return MAX_GAMES_PER_SET;
  const set = Math.floor(cursor / 2);
  if (set < 1) return MAX_GAMES_PER_SET;
  // Une manche PLUS LOIN est entamée ⇒ celle-ci n'est pas la dernière.
  if (grid.slice((set + 1) * 2).some((c) => c != null)) return MAX_GAMES_PER_SET;
  return MAX_LAST_SET_POINTS;
}

/**
 * Valeurs proposées par le pavé pour la case active. La dernière manche du padel se joue le
 * plus souvent en jeu décisif (7 ou 10 points) : sans ces touches, ce score est INSAISISSABLE.
 *
 * ⚠️ Le pavé s'arrête à 12 là où le serveur accepte jusqu'à 30 (`MAX_LAST_SET_POINTS`) : il
 * guide vers le courant, il ne redéfinit pas la règle. Un 15-13 reste valide — il se tape au
 * clavier, il ne se clique pas.
 */
export function keypadValues(cursor: number, grid: Grid): number[] {
  if (cellCeiling(cursor, grid) === MAX_GAMES_PER_SET) return SET_KEYS;
  return Array.from({ length: DECIDER_KEYPAD_MAX + 1 }, (_, i) => i);
}

/** Vainqueur d'un set complet (deux cases remplies, distinctes), sinon null. */
export function setWinner(grid: Grid, setIndex: number): 1 | 2 | null {
  const a = grid[setIndex * 2];
  const b = grid[setIndex * 2 + 1];
  if (a == null || b == null || a === b) return null;
  return a > b ? 1 : 2;
}

/** Sets complets (deux cases remplies) → SetScore[] pour validation / vainqueur / payload. */
export function gridToSets(grid: Grid): SetScore[] {
  const out: SetScore[] = [];
  for (let s = 0; s < 3; s++) {
    const a = grid[s * 2];
    const b = grid[s * 2 + 1];
    if (a != null && b != null) out.push([a, b]);
  }
  return out;
}

/**
 * Prochaine case à éditer après `from`. -1 = plus de case (fin de grille, ou match déjà
 * décidé 2-0 après le 2e set → le 3e set reste facultatif et vide).
 */
export function nextCursor(grid: Grid, from: number): number {
  if (from === 3) {
    const w1 = setWinner(grid, 0);
    const w2 = setWinner(grid, 1);
    if (w1 && w1 === w2) return -1;
  }
  return from >= 5 ? -1 : from + 1;
}

/** Écrit `digit` dans la case active et renvoie le curseur avancé. No-op si curseur hors grille. */
export function applyDigit(grid: Grid, cursor: number, digit: number): { grid: Grid; cursor: number } {
  if (cursor < 0 || cursor > 5) return { grid, cursor };
  const next = [...grid] as Grid;
  next[cursor] = digit;
  return { grid: next, cursor: nextCursor(next, cursor) };
}

/**
 * ⌫ : efface la case active si elle porte une valeur ; sinon recule jusqu'à la dernière
 * case remplie et l'efface. Le curseur suit la case effacée.
 */
export function backspace(grid: Grid, cursor: number): { grid: Grid; cursor: number } {
  const next = [...grid] as Grid;
  if (cursor >= 0 && cursor <= 5 && next[cursor] != null) {
    next[cursor] = null;
    return { grid: next, cursor };
  }
  const start = cursor < 0 ? 5 : cursor - 1;
  for (let i = start; i >= 0; i--) {
    if (next[i] != null) { next[i] = null; return { grid: next, cursor: i }; }
  }
  return { grid: next, cursor: cursor < 0 ? 0 : cursor };
}

export interface KeyResult {
  grid: Grid;
  cursor: number;
  /** La case active peut encore recevoir un SECOND chiffre (10-30 sur une manche décisive). */
  pending: boolean;
  /** Le composant doit-il consommer l'événement (`preventDefault`) ? */
  handled: boolean;
}

/**
 * Une frappe clavier appliquée à la grille. Modèle PUR, sans minuteur : un délai rendrait le
 * comportement dépendant de la vitesse de frappe, et intestable.
 *
 * ⚠️ **Le curseur n'avance que si la valeur ne peut plus grandir.** Une case ordinaire (plafond 9)
 * avance toujours ; une case décisive (plafond 30) retient 1, 2 et 3, qui peuvent devenir 10-19,
 * 20-29 ou 30.
 * ⚠️ La retenue est portée par `pending`, PAS déduite de « la case a une valeur » : cliquer une
 * case déjà remplie pour la corriger doit REMPLACER, jamais étendre.
 * ⚠️ Ni `Tab` ni `Espace` : `Tab` sert à atteindre « Annuler » et « Enregistrer » (l'intercepter
 * enfermerait un utilisateur au clavier dans la grille), et `Espace` active le bouton du pavé qui
 * a le focus — la même frappe déplacerait le curseur ET écrirait un chiffre.
 */
export function applyKey(grid: Grid, cursor: number, pending: boolean, key: string): KeyResult {
  if (key === 'Backspace') {
    const r = backspace(grid, cursor);
    return { grid: r.grid, cursor: r.cursor, pending: false, handled: true };
  }
  if (key === 'ArrowRight') {
    return { grid, cursor: cursor < 0 || cursor >= 5 ? cursor : cursor + 1, pending: false, handled: true };
  }
  if (key === 'ArrowLeft') {
    return { grid, cursor: cursor < 0 ? 5 : Math.max(0, cursor - 1), pending: false, handled: true };
  }
  if (!/^[0-9]$/.test(key) || cursor < 0 || cursor > 5) {
    return { grid, cursor, pending, handled: false };
  }

  const digit = Number(key);
  const ceiling = cellCeiling(cursor, grid);
  const current = grid[cursor];

  // Second chiffre d'une case retenue : n'étend que si le nombre obtenu tient dans le plafond.
  if (pending && current != null) {
    const grown = current * 10 + digit;
    if (grown <= ceiling) {
      const next = [...grid] as Grid;
      next[cursor] = grown;
      return { grid: next, cursor: nextCursor(next, cursor), pending: false, handled: true };
    }
  }

  const next = [...grid] as Grid;
  next[cursor] = digit;
  const canGrow = digit >= 1 && digit * 10 <= ceiling;
  return {
    grid: next,
    cursor: canGrow ? cursor : nextCursor(next, cursor),
    pending: canGrow,
    handled: true,
  };
}

/**
 * Ce qui empêche d'enregistrer, en une phrase — ou `null` si le score est enregistrable.
 *
 * ⚠️ Rend `null` sur une grille VIERGE : annoncer un manque avant la première frappe serait du
 * bruit. Le silence ne recommence qu'une fois quelque chose de tenté.
 * ⚠️ Ne réimplémente PAS la règle : le dernier cas délègue à `validSets`, le jumeau gardé. Les
 * cas précédents ne font que NOMMER une cause plus précise avant d'y arriver.
 */
export function gridBlocker(grid: Grid): string | null {
  if (grid.every((c) => c == null)) return null;
  for (let s = 0; s < 3; s++) {
    const a = grid[s * 2];
    const b = grid[s * 2 + 1];
    if ((a == null) !== (b == null)) return 'Remplis les deux cases de la manche.';
    if (a != null && b != null && a === b) return 'Une manche ne peut pas être à égalité.';
    // Dit AVANT « il faut un vainqueur » : « 1-0 / 1-0 » en a un, ce n'est pas ce qui cloche.
    if (a != null && b != null && Math.max(a, b) < MIN_GAMES_TO_WIN_SET) {
      return `Une manche se gagne en ${MIN_GAMES_TO_WIN_SET} jeux au moins.`;
    }
  }
  const sets = gridToSets(grid);
  if (sets.length < MIN_MATCH_SETS) return 'Il faut au moins deux manches.';
  if (!validSets(sets)) return 'Il faut un vainqueur : 2-0 ou 2-1.';
  return null;
}
