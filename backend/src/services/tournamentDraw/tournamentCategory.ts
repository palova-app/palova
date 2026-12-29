/**
 * Catégories officielles de tournoi padel de la FFT (P25 → P3000).
 *
 * Le nom de la catégorie EST le nombre de points que marque la paire victorieuse :
 * un P250 donne 250 points à son vainqueur. C'est la seule valeur du barème qui se
 * lit sans table (cf. `fftPoints.ts` pour le reste).
 *
 * ⚠️ L'échelle a changé au 1ᵉʳ septembre 2026 : le **P1500 a disparu**, le **P2000**
 * prend sa place d'avant-dernier échelon et le **P3000** est créé. Un tournoi déjà
 * enregistré en P1500 reste donc LISIBLE (`isKnownCategory`) alors qu'il n'est plus
 * PROPOSÉ (`TOURNAMENT_CATEGORY_ORDER`) — sans cette distinction, ouvrir puis
 * réenregistrer un vieux tournoi le ferait refuser par sa propre catégorie.
 *
 * Miroir frontend : `frontend/lib/tournament/tournamentCategory.ts` (garde :
 * `frontend/__tests__/lib/tournament/tournamentCategory.test.ts`, qui LIT ce fichier).
 */

/** Les catégories en vigueur, de la plus petite à la plus grande. */
export type TournamentCategoryKey =
  | 'P25' | 'P50' | 'P100' | 'P250' | 'P500' | 'P1000' | 'P2000' | 'P3000';

/** Ordre d'affichage — c'est aussi l'ordre croissant de niveau. */
export const TOURNAMENT_CATEGORY_ORDER: TournamentCategoryKey[] = [
  'P25', 'P50', 'P100', 'P250', 'P500', 'P1000', 'P2000', 'P3000',
];

/**
 * Catégories retirées du calendrier fédéral mais encore portées par des tournois
 * enregistrés avant leur retrait. On les accepte en écriture, on ne les offre plus.
 */
export const RETIRED_CATEGORIES: readonly string[] = ['P1500'];

/** Points marqués par la paire victorieuse — la catégorie porte son propre barème. */
export const CATEGORY_WINNER_POINTS: Record<TournamentCategoryKey, number> = {
  P25: 25, P50: 50, P100: 100, P250: 250, P500: 500, P1000: 1000, P2000: 2000, P3000: 3000,
};

/** Vrai pour une catégorie en vigueur (donc proposable à la création). */
export function isTournamentCategory(v: unknown): v is TournamentCategoryKey {
  return typeof v === 'string' && (TOURNAMENT_CATEGORY_ORDER as string[]).includes(v);
}

/** Vrai pour une catégorie en vigueur OU retirée — le périmètre de ce qu'on sait lire. */
export function isKnownCategory(v: unknown): boolean {
  return isTournamentCategory(v) || (typeof v === 'string' && RETIRED_CATEGORIES.includes(v));
}

/**
 * Garde d'écriture : une catégorie inconnue est refusée.
 *
 * Jusqu'ici le serveur écrivait la chaîne telle quelle (`setStr('category', …)`), donc
 * n'importe quel texte — une faute de frappe rendait le tournoi inclassable au barème
 * sans que rien ne le dise.
 */
export function validateTournamentCategory(v: unknown): string {
  if (typeof v !== 'string' || !isKnownCategory(v.trim())) throw new Error('VALIDATION_ERROR');
  return v.trim();
}
