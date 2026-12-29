/**
 * Poids d'une paire pour le seeding. Règle FFT : somme des points de classement des
 * deux joueurs, tri décroissant (le tri lui-même vit dans compose.ts/seedTeams).
 * Le poids saisi à la main reste une soupape quand un classement est inconnu.
 */

export const MAX_RANK_POINTS = 100_000;

/** Somme des deux classements si les deux sont connus, sinon le poids manuel, sinon null. */
export function pairWeight(
  captainPts: number | null,
  partnerPts: number | null,
  manual: number | null,
): number | null {
  if (captainPts !== null && partnerPts !== null) return captainPts + partnerPts;
  return manual;
}

/** Contrôle d'un classement saisi. `null` est une valeur légitime (« pas renseigné »). */
export function validateRankPoints(v: number | null): number | null {
  if (v === null) return null;
  if (!Number.isInteger(v) || v < 0 || v > MAX_RANK_POINTS) throw new Error('VALIDATION_ERROR');
  return v;
}
