// Diversité d'adversaires : le garde-fou du CLASSEMENT contre les matchs fabriqués.
// Module PUR, aucun I/O.

/**
 * Nombre d'adversaires distincts qu'un joueur doit avoir affrontés pour figurer au classement
 * d'un club.
 *
 * ⚠️ La valeur n'est pas arbitraire : quatre complices qui rejouent entre eux ne peuvent
 * affronter que **3** personnes, même en faisant tourner les équipes à chaque match. Le seuil à
 * 4 tranche donc exactement entre « ce groupe ne s'est mesuré à personne d'autre » et « ce
 * joueur est comparable au reste du club ». Le descendre à 3 rouvrirait la porte en grand.
 *
 * ⚠️ Mesuré le 2026-08-10 sur le moteur : quatre complices dont le même camp gagne 6-0/6-0
 * portent leur joueur à 5,1/8 en CINQ matchs (puis 5,5 en dix, 6,2 en quarante — Glicko freine,
 * mais bien trop tard). Le coût de la fraude, lui, est de cinq créneaux payés.
 *
 * ⚠️ Ce filtre ne retire RIEN d'autre que la place au classement : le niveau du joueur continue
 * d'exister et de servir aux parties ouvertes. Un groupe d'amis qui joue en vase clos n'est pas
 * puni, il n'est simplement pas comparable — ce qui est la vérité.
 */
export const MIN_DISTINCT_OPPONENTS = 4;

export interface VarietyMatch { players: { userId: string; team: number }[] }

/** userId → nombre d'adversaires distincts, tous matchs confondus. */
export function distinctOpponents(matches: VarietyMatch[]): Map<string, number> {
  const seen = new Map<string, Set<string>>();
  for (const m of matches) {
    for (const p of m.players) {
      const set = seen.get(p.userId) ?? new Set<string>();
      for (const o of m.players) if (o.team !== p.team) set.add(o.userId);
      seen.set(p.userId, set);
    }
  }
  return new Map([...seen].map(([userId, s]) => [userId, s.size]));
}
