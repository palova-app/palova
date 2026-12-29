// Helpers purs pour la saisie/affichage des résultats de match. Miroir léger de la logique backend.

export type SetScore = [number, number];

export function scoreLine(sets: SetScore[]): string {
  if (!sets.length) return '—';
  return sets.map(([a, b]) => `${a}-${b}`).join(' / ');
}

/** Une réservation peut donner lieu à un résultat si elle est passée et a exactement 4 participants. */
export function canRecordResult(
  reservation: { endTime: string; participants: { userId: string }[] },
  now: Date,
): boolean {
  return new Date(reservation.endTime).getTime() <= now.getTime() && reservation.participants.length === 4;
}

/**
 * Bornes d'un score de match de club. ⚠️ JUMELLES de celles de `validateMatchSets`
 * (backend/src/services/rating/score.ts) — un test d'alignement LIT le fichier backend
 * (`__tests__/lib/match/match.test.ts`), en élargir une d'un seul côté fait échouer la suite.
 */
export const MIN_MATCH_SETS = 2;
export const MAX_MATCH_SETS = 3;
export const MAX_GAMES_PER_SET = 9;
export const MAX_LAST_SET_POINTS = 30;
/** Jeux (ou points) qu'il faut au moins pour gagner une manche. Miroir du backend. */
export const MIN_GAMES_TO_WIN_SET = 4;

/**
 * Sets valides : 2 ou 3 manches, pas d'égalité DANS une manche, et une équipe en gagne
 * STRICTEMENT plus que l'autre — donc 2-0 ou 2-1, jamais autre chose. Chaque jeu 0–9, SAUF la
 * dernière manche, qui va de 0 à 30 sans trou : un jeu décisif final se joue en 7 ou 10 points
 * et se gagne à deux points d'écart, donc 8-6, 9-7 et 10-8 sont tous légitimes.
 *
 * ⚠️ Un match INTERROMPU ne passe pas par ici — il a son propre geste, sans score.
 * ⚠️ Miroir de `validateMatchSets` (backend/src/services/rating/score.ts). Le test
 * `__tests__/lib/match/match.test.ts` LIT le fichier backend : en élargir une d'un seul côté fait
 * échouer la suite.
 */
export function validSets(sets: SetScore[]): boolean {
  if (sets.length < MIN_MATCH_SETS || sets.length > MAX_MATCH_SETS) return false;
  const bornes = sets.every(([a, b], i) => {
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a === b) return false;
    const plafond = i === sets.length - 1 ? MAX_LAST_SET_POINTS : MAX_GAMES_PER_SET;
    // Une manche se GAGNE : « 1-0 / 1-0 » passait toutes les autres règles.
    return Math.max(a, b) <= plafond && Math.max(a, b) >= MIN_GAMES_TO_WIN_SET;
  });
  if (!bornes) return false;
  let s1 = 0;
  for (const [a, b] of sets) if (a > b) s1++;
  return s1 * 2 !== sets.length;
}

export function winnerFromSets(sets: SetScore[]): 1 | 2 {
  let s1 = 0, s2 = 0;
  for (const [a, b] of sets) { if (a > b) s1++; else if (b > a) s2++; }
  return s1 >= s2 ? 1 : 2;
}

/**
 * Libellé d'une équipe en prénoms : « Lucas & Jean ». En cas de prénom en double DANS LE
 * MATCH (`allPlayers`), on ajoute l'initiale du nom pour lever l'ambiguïté : « Jean D. & Jean M. ».
 * Réservé aux petits écrans / lignes concaténées où le prénom+nom complet des deux équipes
 * ne tient pas sur une ligne.
 */
export function teamFirstNamesLabel(
  team: { firstName: string; lastName: string; pseudo?: string | null }[],
  allPlayers: { firstName: string; lastName: string; pseudo?: string | null }[],
): string {
  const counts = new Map<string, number>();
  for (const p of allPlayers) {
    const key = p.firstName.trim().toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return team
    .map((p) => {
      const first = p.firstName.trim();
      const last = p.lastName.trim();
      const collides = (counts.get(first.toLowerCase()) ?? 0) > 1;
      return collides && last ? `${first} ${last[0].toUpperCase()}.` : first;
    })
    .join(' & ');
}

export interface MatchPlayerLite {
  userId: string;
  team: number;
  firstName: string;
  lastName: string;
  isMe: boolean;
}

/** Partenaire(s) = ma propre équipe sans moi ; adversaires = l'autre équipe. Générique sur T
 *  (≥ MatchPlayerLite) pour que les champs additionnels d'un appelant (ex. pseudo) survivent
 *  au tri au lieu d'être effacés par le type de retour. */
export function splitTeams<T extends MatchPlayerLite>(players: T[], myTeam: number): {
  partners: T[];
  opponents: T[];
} {
  return {
    partners: players.filter((p) => p.team === myTeam && !p.isMe),
    opponents: players.filter((p) => p.team !== myTeam),
  };
}
