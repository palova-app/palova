/**
 * Section lue en ce moment sur une page à ancres : la dernière dont le haut a passé le milieu de
 * l'écran. `tops` = hauts des sections relatifs à la fenêtre, dans l'ordre de la page ; renvoie
 * l'indice (0 tant qu'aucune n'y est).
 * ⚠️ En butée de page, le repère descend au bas de l'écran : une dernière section courte ne peut
 * pas remonter jusqu'au milieu, son onglet ne s'allumerait jamais. `scrollY > 0` : une page qui
 * tient dans l'écran est « en butée » sans qu'on ait bougé.
 */
export function activeSection(tops: number[], view: { height: number; scrollY: number; pageHeight: number }): number {
  const atEnd = view.scrollY > 0 && view.scrollY + view.height >= view.pageHeight - 2;
  const line = atEnd ? view.height : view.height / 2;
  let active = 0;
  tops.forEach((top, i) => { if (top < line) active = i; });
  return active;
}
