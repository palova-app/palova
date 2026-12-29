/**
 * Les palettes de la section tournoi — **les CLÉS, pas les couleurs**.
 *
 * Depuis le 2026-09-22 le juge-arbitre choisit la couleur de son épreuve. C'est une propriété du
 * TOURNOI et non une préférence de personne : la page joueur et l'écran de salle la portent
 * aussi, donc deux J/A sur la même épreuve ne peuvent pas se contredire, et le public voit la
 * couleur de l'épreuve — pas le goût de celui qui arbitre.
 *
 * ⚠️ **Le serveur ne connaît AUCUN hex, et c'est délibéré.** Les huit teintes de chaque palette
 * vivent dans `frontend/lib/tournament/tournamentPalette.ts`, avec les mesures de contraste qui les
 * justifient. Recopier les couleurs ici en ferait deux listes à tenir d'accord pour rien : le
 * serveur n'en a besoin que pour refuser une clé inconnue. Le seul contrat partagé est donc la
 * liste des clés — c'est exactement ce que garde `frontend/__tests__/lib/tournament/tournamentPalette.test.ts`,
 * qui LIT ce fichier (modèle `scoreFormat.test.ts`).
 *
 * ⚠️ **Pas d'enum Prisma**, comme `tournamentCategory` : la colonne est un `TEXT` nullable.
 * Ajouter une palette ne demande donc aucune migration.
 */

/**
 * ⚠️ **Une seule instruction, terminée par `;`** — la garde frontend parse cette déclaration
 * telle quelle. La couper en deux lignes d'union ou l'entourer d'autre chose casse le test.
 */
export type TournamentPaletteKey = 'BLEU' | 'VIOLET' | 'FRAMBOISE';

/** Ordre d'affichage du sélecteur. Le défaut d'abord. */
export const TOURNAMENT_PALETTE_ORDER: TournamentPaletteKey[] = ['BLEU', 'VIOLET', 'FRAMBOISE'];

/**
 * ⚠️ **Le défaut n'est PAS un défaut de COLONNE.** La colonne est nullable et reste vide pour
 * tous les tournois créés avant le 2026-09-22 : un `DEFAULT` en base serait une seconde source
 * de vérité, qui dériverait le jour où l'on change de palette par défaut. `null` et « clé
 * inconnue » se résolvent au même endroit, côté lecture.
 */
export const DEFAULT_TOURNAMENT_PALETTE: TournamentPaletteKey = 'BLEU';

export function isTournamentPalette(v: unknown): v is TournamentPaletteKey {
  return typeof v === 'string' && (TOURNAMENT_PALETTE_ORDER as string[]).includes(v);
}

/**
 * Ce que le serveur RÉPOND. ⚠️ Jamais `null` vers le client : une valeur absente ou devenue
 * inconnue (base plus récente que le déploiement) retombe sur le défaut ici, une fois, plutôt
 * que dans chacun des écrans qui la lisent.
 */
export function resolveTournamentPalette(v: unknown): TournamentPaletteKey {
  return isTournamentPalette(v) ? v : DEFAULT_TOURNAMENT_PALETTE;
}
