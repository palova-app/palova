// Conversion d'un score set-par-set en score Glicko ∈ [0,1] pondéré par la MARGE.
// [jeuxÉquipe1, jeuxÉquipe2] par set.

export type SetScore = [number, number];

/** Nombre minimum de manches d'un match de club. Un match se joue au meilleur de trois. */
export const MIN_MATCH_SETS = 2;
/** Nombre maximum de manches d'un match de club (la grille de saisie en propose 3). */
export const MAX_MATCH_SETS = 3;
/** Nombre de jeux maximum dans une manche ORDINAIRE (9 = le plus haut chiffre du pavé). */
export const MAX_GAMES_PER_SET = 9;
/** Points maximum de la DERNIÈRE manche, qui peut être un jeu décisif (7 ou 10 points). */
export const MAX_LAST_SET_POINTS = 30;
/**
 * Jeux (ou points) qu'il faut AU MOINS pour gagner une manche.
 *
 * ⚠️ 4, et pas 6 : c'est le format le plus court réellement joué (manches en 4 jeux, FFT). Un
 * jeu décisif final se gagne en 7 ou 10 points, donc très au-dessus. Sans ce plancher,
 * « 1-0 / 1-0 » était un score parfaitement valide — deux manches, vainqueur strict, bornes
 * respectées — et comptait pour le niveau comme un vrai match.
 */
export const MIN_GAMES_TO_WIN_SET = 4;

/**
 * Manches saisies → paires d'entiers, ou `VALIDATION_ERROR`. SEUL point d'entrée d'un score
 * de match de club dans le système : la saisie joueur ET la correction staff d'un litige.
 *
 * ⚠️ Sans ce filtre, un score forgé (`[[6]]`, `[['a','b']]`) traverse `outcomeScore` en NaN
 * jusqu'à `PlayerRating.displayLevel` — que Postgres accepte, qui classe le joueur au-dessus
 * de tous les autres, et que `teamAggregate` propage à 2 adversaires de plus par match joué.
 * ⚠️ Une manche NULLE est refusée : `winningTeam` désignerait l'équipe 1 par convention alors
 * que `outcomeScore` rendrait 0,5 — un vainqueur affiché sans effet sur le niveau.
 *
 * ⚠️ **La règle tient en une phrase : 2 ou 3 manches, et une équipe en gagne STRICTEMENT plus
 * que l'autre** — donc 2-0 ou 2-1, jamais autre chose (2026-08-12).
 * Elle remplace trois règles séparées : le minimum d'une manche, le vainqueur par convention
 * à égalité de manches (`[[6,4],[3,6]]` donnait la victoire à l'équipe 1 sur un match que
 * personne n'avait gagné, et ça comptait pour le niveau), et le besoin d'un contrôle propre
 * aux corrections. Un match INTERROMPU ne passe donc plus par ici : il a son propre geste.
 *
 * ⚠️ La DERNIÈRE manche va de 0 à 30 SANS TROU. La bande 8-9 était exclue en supposant qu'un
 * décisif final soit toujours en 10 points ; un décisif en 7 points se gagne à deux points
 * d'écart, donc 8-6 et 9-7 sont légitimes et étaient refusés en silence.
 * ⚠️ Une manche ORDINAIRE est bornée à 9 (2026-08-16) — le plafond suit le pavé, qui va de 0 à 9
 * pour que le clavier et le pavé proposent exactement les mêmes chiffres. Un 9-3 n'existe pas au
 * padel, mais un `9` refusé en silence est un défaut pire que le score improbable qu'il autorise :
 * le contrôle réel est la confirmation par un adversaire sous 24 h.
 *
 * ⚠️ Bornes alignées sur `validSets` (frontend/lib/match/match.ts), qui décide de ce qui est
 * saisissable, ET sur `keypadValues` (frontend/lib/match/scoreGrid.ts) : élargir ici sans élargir
 * là-bas ne débloque rien.
 */
export function validateMatchSets(raw: unknown): SetScore[] {
  if (!Array.isArray(raw) || raw.length < MIN_MATCH_SETS || raw.length > MAX_MATCH_SETS) {
    throw new Error('VALIDATION_ERROR');
  }
  const sets = raw.map((s, i) => {
    if (!Array.isArray(s) || s.length !== 2) throw new Error('VALIDATION_ERROR');
    const [a, b] = s as unknown[];
    if (!Number.isInteger(a) || !Number.isInteger(b) || (a as number) < 0 || (b as number) < 0 || a === b) {
      throw new Error('VALIDATION_ERROR');
    }
    // La dernière manche peut être un jeu décisif (7 ou 10 points, gagné à 2 d'écart) ; les
    // autres sont des sets ordinaires.
    const ceiling = i === raw.length - 1 ? MAX_LAST_SET_POINTS : MAX_GAMES_PER_SET;
    if (Math.max(a as number, b as number) > ceiling) throw new Error('VALIDATION_ERROR');
    // Une manche se GAGNE : sans plancher, « 1-0 / 1-0 » passait toutes les autres règles.
    if (Math.max(a as number, b as number) < MIN_GAMES_TO_WIN_SET) throw new Error('VALIDATION_ERROR');
    return [a as number, b as number] as SetScore;
  });

  // Un vainqueur STRICT : sur un nombre pair de manches, une égalité 1-1 n'en désigne aucun.
  let s1 = 0;
  for (const [a, b] of sets) if (a > b) s1++;
  if (s1 * 2 === sets.length) throw new Error('VALIDATION_ERROR');
  return sets;
}

/** Équipe vainqueure (au nombre de sets gagnés ; égalité improbable → équipe 1). */
export function winningTeam(sets: SetScore[]): 1 | 2 {
  let s1 = 0;
  let s2 = 0;
  for (const [a, b] of sets) {
    if (a > b) s1++;
    else if (b > a) s2++;
  }
  return s1 >= s2 ? 1 : 2;
}

/** Score ∈ [0,1] du point de vue de `team`, basé sur le ratio de jeux : 6-0/6-0 ≈ 1, 7-6/7-6 ≈ 0,54. */
export function outcomeScore(sets: SetScore[], team: 1 | 2): number {
  let forG = 0;
  let againstG = 0;
  for (const [a, b] of sets) {
    if (team === 1) { forG += a; againstG += b; }
    else { forG += b; againstG += a; }
  }
  const total = forG + againstG;
  if (total === 0) return 0.5;
  const s = 0.5 + 0.5 * (forG - againstG) / total;
  return Math.max(0, Math.min(1, s));
}
