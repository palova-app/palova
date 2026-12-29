// Recherche d'un joueur dans l'historique de matchs d'une fiche. Module PUR.
//
// ⚠️ **Le filtre s'applique côté SERVEUR, avant la pagination — jamais côté client sur la page
// affichée.** L'historique est servi par tranches de 10 : filtrer la tranche donnerait « aucun
// match » pour un partenaire bien réel dès qu'il n'apparaît qu'au 12ᵉ match, sans que rien à
// l'écran ne l'explique. C'est la même erreur que celle qui faisait afficher « 10 matchs » sous
// un en-tête annonçant le vrai total (cf. playerAggregate.ts).
//
// ⚠️ **Le filtre ne touche QUE la liste des matchs, jamais le bilan** : les statistiques d'un
// joueur ne changent pas parce qu'on cherche un nom dans son historique.

/** Minuscules, sans accents, espaces resserrés — pour que « lea » trouve « Léa ». */
export function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export interface SearchablePlayer {
  userId: string;
  firstName: string;
  lastName: string;
}

/**
 * Vrai si l'un des joueurs du match — le sujet de la fiche excepté — répond à la recherche.
 *
 * ⚠️ **Le sujet est exclu** : sur la fiche d'Inès, taper « Inès » retournerait sinon la
 * totalité de l'historique, ce qui n'est pas ce qu'on cherche en tapant un nom ici. La
 * question posée par ce champ est toujours « avec ou contre qui ».
 *
 * Chaque mot de la recherche doit se retrouver dans le nom complet d'un MÊME joueur : « jean
 * dup » trouve Jean Dupont, mais pas un match où jouent un Jean et une Dupont différents.
 */
export function matchHasPlayer(players: SearchablePlayer[], query: string, subjectId: string): boolean {
  const needle = normalizeSearch(query);
  if (!needle) return true; // recherche vide = aucun filtre
  const words = needle.split(' ');
  return players.some((p) => {
    if (p.userId === subjectId) return false;
    const full = normalizeSearch(`${p.firstName} ${p.lastName}`);
    return words.every((w) => full.includes(w));
  });
}
