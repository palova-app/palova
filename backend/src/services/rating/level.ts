// Traduction note interne Glicko ↔ échelle padel 0–8 (référentiel French Padel Shop),
// + constantes de départ et statut provisoire. Module PUR.

export const LEVEL_MIN_RATING = 1000; // displayLevel 0
export const LEVEL_MAX_RATING = 2100; // displayLevel 8
export const DEFAULT_RD = 350;        // incertitude initiale (= MAX_RD)
export const DEFAULT_VOLATILITY = 0.06;
export const PROVISIONAL_RD_THRESHOLD = 110; // au-dessus = « en calibrage »
export const SKIP_DEFAULT_LEVEL = 3;  // auto-éval « passée » → départ neutre

/** Nb minimum de matchs joués pour figurer au classement du club. */
export const MIN_RANKED_MATCHES = 5;

// 1 → 8, dans l'ordre du référentiel.
export const TIERS = [
  'Débutant', 'Perfectionnement', 'Élémentaire', 'Intermédiaire',
  'Confirmé', 'Avancé', 'Expert', 'Élite',
] as const;

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** Note interne → niveau 0–8 arrondi au dixième. */
export function ratingToLevel(rating: number): number {
  const lvl = ((rating - LEVEL_MIN_RATING) / (LEVEL_MAX_RATING - LEVEL_MIN_RATING)) * 8;
  return Math.round(clamp(lvl, 0, 8) * 10) / 10;
}

/** Niveau 0–8 → note interne (mapping inverse exact). */
export function levelToRating(level: number): number {
  return LEVEL_MIN_RATING + (clamp(level, 0, 8) / 8) * (LEVEL_MAX_RATING - LEVEL_MIN_RATING);
}

export function isProvisional(rd: number): boolean {
  return rd > PROVISIONAL_RD_THRESHOLD;
}

/** Palier nommé d'un niveau (jamais sous le palier 1, jamais au-dessus du 8). */
export function namedTier(level: number): string {
  const idx = clamp(Math.round(level), 1, 8);
  return TIERS[idx - 1];
}

/** Clé du sport qui porte le système de niveau (grille Padel Magazine). */
export const LEVEL_SPORT_KEY = 'padel';

/** Ce sport utilise-t-il le système de niveau ? (padel uniquement) */
export function sportHasLevels(sportKey?: string | null): boolean {
  return sportKey === LEVEL_SPORT_KEY;
}

/**
 * Sports où l'on peut ouvrir une partie à d'autres joueurs (« cherche un partenaire »).
 *
 * ⚠️ **DISTINCT de `sportHasLevels`, et c'est tout l'intérêt de les voir côte à côte.** Ouvrir
 * sa partie et être noté sont deux choses : le tennis a des parties ouvertes et AUCUN niveau
 * Palova (son classement appartient à la FFT). Élargir `sportHasLevels` au tennis ferait entrer
 * des matchs de tennis dans le Glicko, le classement du club et la grille des 8 paliers — donc
 * ne jamais « simplifier » en fusionnant les deux.
 *
 * ⚠️ Le GENRE d'une partie (Féminine / Mixte) reste lui aussi padel : `assertMixedTeams` suppose
 * deux équipes de deux, et « mixte » sur un simple mettrait l'homme et la femme FACE À FACE.
 */
export const OPEN_MATCH_SPORT_KEYS = ['padel', 'tennis'] as const;

export function sportHasOpenMatches(sportKey?: string | null): boolean {
  return (OPEN_MATCH_SPORT_KEYS as readonly string[]).includes(sportKey ?? '');
}

/**
 * Sports dont le roster a DEUX CAMPS — donc un mini-terrain, et non une liste plate.
 *
 * ⚠️ **TROISIÈME question, à ne fusionner ni avec `sportHasLevels` ni avec
 * `sportHasOpenMatches`.** « Se joue en opposition » n'a rien à voir avec « on peut y chercher
 * un partenaire » : le squash, le badminton et le pickleball n'entrent pas dans /parties (ce
 * sont deux marchés que Palova n'adresse pas), mais leurs réservations opposent bel et bien
 * deux camps. Jusqu'au 2026-08-23 la dérivation d'équipes empruntait `sportHasOpenMatches`
 * faute d'avoir posé la question, et ces trois sports se retrouvaient sur une liste plate :
 * l'organisateur ajoutait son adversaire par une recherche nue, sans voir qui joue contre qui.
 *
 * ⚠️ **Liste explicite, jamais « tout sauf »** : un sport inconnu rend `false`. Le catalogue
 * n'accueille aujourd'hui que des sports de raquette, mais rien n'interdit d'y poser demain une
 * salle ou un mur d'entraînement — un « VS » y serait faux, et un défaut permissif l'imposerait
 * en silence.
 *
 * ⚠️ Le repère G/D des places, lui, découle de la CAPACITÉ (`half >= 2`, cf. `MatchTeams`), pas
 * de cette liste ; et le placement par côté déclaré (`applySidePlacement`) reste padel.
 */
export const TEAMED_SPORT_KEYS = ['padel', 'tennis', 'pickleball', 'squash', 'badminton'] as const;

export function sportHasTeams(sportKey?: string | null): boolean {
  return (TEAMED_SPORT_KEYS as readonly string[]).includes(sportKey ?? '');
}

/**
 * Fragment `where` Prisma « ce ClubSport porte des parties ouvertes » — **point de passage
 * UNIQUE des LECTURES**.
 *
 * ⚠️ Sans lui, élargir la seule ÉCRITURE ne sert à rien : la partie de tennis se crée puis
 * n'apparaît nulle part (liste du club, vitrine nationale, page de la partie, chat, « Ça joue
 * bientôt »), sans qu'un seul message l'explique. Chaque liste doit appeler cette fonction.
 * Elle rend un objet NEUF à chaque appel : un littéral partagé finirait muté par un appelant.
 */
export function openMatchClubSportWhere() {
  return { sport: { key: { in: [...OPEN_MATCH_SPORT_KEYS] } } };
}
