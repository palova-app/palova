import { relativeLuminance, Theme } from '@/lib/theme/theme';

/**
 * Fond du fil de discussion — le lavis sur lequel les bulles se détachent.
 *
 * ⚠️ **Le fil se CREUSE, il ne se teinte pas — l'accent du club n'entre PAS ici.** Deux jets
 * l'y ont mis, les deux ont été défaits par la MESURE, jamais par l'œil :
 * 1. `blend(accent, th.bg, 0.05)` — invisible de nuit (5 % d'un bleu moyen sur du presque-noir,
 *    vu en capture), et invisible de jour chez tout club à l'accent CLAIR (un ambre ne gagnait
 *    que 1,03 sur son fond de page, là où il en faut 1,06).
 * 2. `blend(accent, th.canvas, 0.05)` — pire encore de nuit : un accent clair ÉCLAIRCIT le
 *    creux jusqu'à le ramener au niveau du fond de page (1,001 en ambre sur l'ambiance neige).
 *
 * Reste `th.canvas` nu, le cran que la palette pose elle-même sous le fond de page. La marche
 * est alors garantie dans les 4 ambiances × 2 modes, **quelle que soit la couleur du club** —
 * et c'est la couleur des BULLES qui porte l'accent, pas leur fond. Même famille que « une
 * garde de contraste verte ≠ de la couleur à l'écran ».
 */
export function threadWash(th: Theme): string {
  return th.canvas;
}

/**
 * Écart perceptible entre deux fonds VOISINS. `contrastRatio` (WCAG) ne sert à rien ici : son
 * éclat de +0,05 écrase toute différence entre deux presque-noirs — il rend 1,03 là où l'œil
 * voit une marche franche. Mesuré sans cet éclat, `canvas` contre `bg` en mode nuit vaut 1,43.
 *
 * Ce n'est PAS un contraste de lecture (rien n'est écrit sur ce lavis), seulement de quoi dire
 * « ce fond-là n'est pas le même que celui-ci ».
 */
export function washStep(a: string, b: string): number {
  const la = relativeLuminance(a) + 0.005;
  const lb = relativeLuminance(b) + 0.005;
  return Math.max(la, lb) / Math.min(la, lb);
}
