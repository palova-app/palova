/**
 * Poids d'une paire pour le seeding. Règle FFT : somme des RANGS des deux joueurs (ce
 * qu'affiche Ten'Up : 35 831 + 54 928 = 90 759), et le PLUS PETIT poids est la meilleure paire.
 * ⚠️ Des rangs, jamais des points : le nom des colonnes (`captainRankPoints`…) est historique.
 * Le poids saisi à la main reste une soupape quand un classement est inconnu.
 */

/**
 * Borne d'un rang ET d'un poids saisi à la main (somme de deux rangs). ⚠️ La FFT classe plus de
 * 120 000 hommes : à 100 000, des joueurs bien réels étaient refusés.
 */
export const MAX_RANK_POINTS = 1_000_000;

/** Meilleure paire d'abord : poids croissant, sans poids en dernier. SEUL comparateur de poids. */
export function comparePairWeight(a: number | null, b: number | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
}

/** Somme des deux classements si les deux sont connus, sinon le poids manuel, sinon null. */
export function pairWeight(
  captainPts: number | null,
  partnerPts: number | null,
  manual: number | null,
): number | null {
  if (captainPts !== null && partnerPts !== null) return captainPts + partnerPts;
  return manual;
}

/** Contrôle d'un classement saisi. `null` est une valeur légitime (« pas renseigné »).
 * ⚠️ Le rang 0 n'existe pas : accepté, il placerait un joueur non classé tête de série n°1. */
export function validateRankPoints(v: number | null): number | null {
  if (v === null) return null;
  if (!Number.isInteger(v) || v < 1 || v > MAX_RANK_POINTS) throw new Error('VALIDATION_ERROR');
  return v;
}
