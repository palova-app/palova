/**
 * Catégories officielles de tournoi padel de la FFT — miroir client du registre backend
 * (`backend/src/services/tournamentDraw/tournamentCategory.ts`).
 *
 * ⚠️ Les deux sont gardés alignés par `frontend/__tests__/lib/tournament/tournamentCategory.test.ts`, qui LIT
 * le fichier backend : une catégorie ajoutée d'un seul côté fait échouer la suite. Même motif
 * que `scoreFormat.ts`.
 *
 * ⚠️ L'échelle a changé au 1ᵉʳ septembre 2026 : le P1500 a disparu, le P3000 est né. La liste
 * de l'admin proposait encore `P1500` et ignorait `P3000` — un club homologuant un P3000 ne
 * pouvait pas le déclarer, et un P1500 créé aujourd'hui aurait porté une catégorie morte.
 */

export type TournamentCategoryKey =
  | 'P25' | 'P50' | 'P100' | 'P250' | 'P500' | 'P1000' | 'P2000' | 'P3000';

/** Ordre d'affichage — c'est aussi l'ordre croissant de niveau. */
export const TOURNAMENT_CATEGORY_ORDER: TournamentCategoryKey[] = [
  'P25', 'P50', 'P100', 'P250', 'P500', 'P1000', 'P2000', 'P3000',
];

/** Retirées du calendrier fédéral : encore lisibles, jamais proposées. */
export const RETIRED_CATEGORIES: readonly string[] = ['P1500'];

/** Points marqués par la paire victorieuse — la catégorie porte son propre barème. */
export const CATEGORY_WINNER_POINTS: Record<TournamentCategoryKey, number> = {
  P25: 25, P50: 50, P100: 100, P250: 250, P500: 500, P1000: 1000, P2000: 2000, P3000: 3000,
};

export function isTournamentCategory(v: unknown): v is TournamentCategoryKey {
  return typeof v === 'string' && (TOURNAMENT_CATEGORY_ORDER as string[]).includes(v);
}

/**
 * Les options du sélecteur pour un tournoi dont la catégorie courante est `current`.
 *
 * ⚠️ Une catégorie retirée qu'un tournoi porte DÉJÀ reste dans la liste, sinon ouvrir sa fiche
 * afficherait un sélecteur où rien n'est coché et le premier enregistrement la changerait en
 * silence.
 */
export function categoryOptions(current?: string): string[] {
  return current && !isTournamentCategory(current) && RETIRED_CATEGORIES.includes(current)
    ? [...TOURNAMENT_CATEGORY_ORDER, current]
    : [...TOURNAMENT_CATEGORY_ORDER];
}
