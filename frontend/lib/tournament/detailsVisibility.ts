/**
 * Ce que les joueurs voient d'un tournoi — miroir client des CLÉS de
 * `backend/src/services/tournamentDraw/detailsVisibility.ts`, gardé aligné par
 * `__tests__/lib/tournament/detailsVisibility.test.ts`, qui LIT le fichier backend.
 *
 * Deux réglages indépendants (paires, tableau), mêmes quatre clés.
 *
 * ⚠️ Le client ne CALCULE jamais ce qui est visible : le serveur sert `pairsVisible` /
 * `drawVisible` sur la fiche du tournoi et refuse lui-même les lectures. Ici, seulement les
 * clés, les défauts (pour pré-cocher le sélecteur) et les libellés.
 */

/** ⚠️ Une seule instruction, terminée par `;` — la garde parse les deux déclarations. */
export type Visibility = 'OPEN' | 'DAY_OF' | 'MANUAL' | 'NEVER';

export const VISIBILITY_ORDER: Visibility[] = ['OPEN', 'DAY_OF', 'MANUAL', 'NEVER'];

export const DEFAULT_PAIRS_VISIBILITY: Visibility = 'OPEN';
export const DEFAULT_DRAW_VISIBILITY: Visibility = 'DAY_OF';

export const PAIRS_VISIBILITY_LABEL: Record<Visibility, string> = {
  OPEN: 'Dès l’inscription',
  DAY_OF: 'Le jour J',
  MANUAL: 'Quand je le décide',
  NEVER: 'Jamais',
};

export const DRAW_VISIBILITY_LABEL: Record<Visibility, string> = {
  OPEN: 'Dès le tirage',
  DAY_OF: 'Au lancement',
  MANUAL: 'Quand je le décide',
  NEVER: 'Jamais',
};

/** Ce que chaque choix implique, dit au J/A au moment où il choisit. */
export const PAIRS_VISIBILITY_HINT: Record<Visibility, string> = {
  OPEN: 'Tout le monde voit qui est inscrit, au fil des inscriptions.',
  DAY_OF: 'La liste s’ouvre au lancement du tableau (ou à l’heure de début). Chaque inscrit voit sa paire, et d’ici là le groupe de discussion ne sert qu’à vos annonces.',
  MANUAL: 'La liste reste cachée jusqu’à ce que vous la publiiez depuis les réglages du tournoi. Chaque inscrit voit sa paire, et d’ici là le groupe de discussion ne sert qu’à vos annonces.',
  NEVER: 'La liste n’est jamais publiée. Chaque inscrit voit sa paire, et le groupe de discussion ne sert qu’à vos annonces.',
};

export const DRAW_VISIBILITY_HINT: Record<Visibility, string> = {
  OPEN: 'Le tableau est en ligne dès que vous tirez, marqué « provisoire » jusqu’au lancement. Le tirage devant la salle ne révélera donc rien.',
  DAY_OF: 'Le tableau apparaît au lancement. Gardez ce choix si vous faites le tirage devant la salle.',
  MANUAL: 'Le tableau reste caché, même après le lancement, jusqu’à ce que vous le publiiez depuis les réglages du tournoi. Une fois le tournoi lancé, chaque inscrit voit quand même son match.',
  NEVER: 'Le tableau n’est jamais publié, ni sur la page ni sur l’écran de salle. Chaque inscrit voit quand même son match : terrain, heure, adversaire.',
};
