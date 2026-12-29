import { LEVEL_TIERS } from './level';

// Choix du dessin de niveau. Module PUR — aucune dépendance UI, aucune horloge.

/** Ce que raconte chaque pose, dans l'ordre des paliers 1→8. Sert le nom accessible du dessin
 *  et sa légende. */
export const MASCOT_POSES: string[] = [
  'Le grillage gagne',
  'Nez contre la vitre',
  'La patience',
  'Le lob d’à côté',
  'La bandeja',
  'Terreur du filet',
  'La vibora',
  'Le 360°',
];

/**
 * Index de mascotte (1–8) d'un palier.
 *
 * ⚠️ **Dérivé du NOM du palier, jamais d'un arrondi refait ici.** Le serveur envoie `level` et
 * `tier` ensemble (`namedTier(level)` = `clamp(round(level), 1, 8)`). Recalculer côté client
 * ferait de cette fonction un jumeau du backend, libre de dériver : on lirait « Confirmé » à
 * côté du dessin d'Avancé. L'alignement des noms est gardé par `__tests__/levelTiers.test.ts`,
 * qui LIT le fichier backend.
 *
 * ⚠️ Le repli sur le nombre ne sert QUE le palier inconnu (payload ancien ou tronqué) : mieux
 * vaut un dessin approché que pas de dessin du tout.
 */
export function mascotForTier(tier?: string | null, level?: number | null): number {
  const found = LEVEL_TIERS.findIndex((t) => t.name === tier);
  if (found >= 0) return found + 1;
  const n = typeof level === 'number' && Number.isFinite(level) ? level : 1;
  return Math.max(1, Math.min(8, Math.round(n)));
}
