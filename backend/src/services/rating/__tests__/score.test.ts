import { outcomeScore, winningTeam, validateMatchSets, SetScore } from '../score';

const crush: SetScore[] = [[6, 0], [6, 0]];
const tight: SetScore[] = [[7, 6], [7, 6]];

describe('winningTeam', () => {
  it('équipe 1 gagne 2 sets', () => expect(winningTeam([[6, 4], [6, 3]])).toBe(1));
  it('équipe 2 gagne 2 sets', () => expect(winningTeam([[4, 6], [3, 6]])).toBe(2));
  it('match en 3 sets gagné par 2', () => expect(winningTeam([[6, 4], [3, 6], [4, 6]])).toBe(2));
});

describe('outcomeScore', () => {
  it('écrasement → score proche de 1 pour le vainqueur', () => {
    expect(outcomeScore(crush, 1)).toBeGreaterThan(0.95);
    expect(outcomeScore(crush, 2)).toBeLessThan(0.05);
  });
  it('victoire serrée → score à peine au-dessus de 0,5', () => {
    expect(outcomeScore(tight, 1)).toBeGreaterThan(0.5);
    expect(outcomeScore(tight, 1)).toBeLessThan(0.6);
  });
  it('battre large rapporte un score plus haut que battre serré', () => {
    expect(outcomeScore(crush, 1)).toBeGreaterThan(outcomeScore(tight, 1));
  });
  it('aucun jeu → 0,5 (neutre)', () => {
    expect(outcomeScore([[0, 0]], 1)).toBe(0.5);
  });
});

describe('validateMatchSets', () => {
  const rejects = (label: string, raw: unknown) =>
    it(`refuse ${label}`, () => expect(() => validateMatchSets(raw)).toThrow('VALIDATION_ERROR'));

  it('accepte un match en 2 sets et rend des paires d entiers', () => {
    expect(validateMatchSets([[6, 4], [6, 3]])).toEqual([[6, 4], [6, 3]]);
  });
  it('accepte un match en 3 sets', () => {
    expect(validateMatchSets([[6, 4], [3, 6], [7, 5]])).toEqual([[6, 4], [3, 6], [7, 5]]);
  });
  // ⚠️ Ces deux cas portaient un set UNIQUE jusqu'au 2026-08-12 ; ce n'est plus un match
  // valide (2 manches minimum). Leur intention est conservée : un 7-6 est un score de manche
  // légitime, et le 0 est une valeur, pas une case vide.
  it('accepte un 7-6 (victoire au jeu décisif)', () => {
    expect(validateMatchSets([[7, 6], [6, 4]])).toEqual([[7, 6], [6, 4]]);
  });
  it('accepte un 6-0 (le 0 est une valeur légitime, pas une case vide)', () => {
    expect(validateMatchSets([[6, 0], [6, 2]])).toEqual([[6, 0], [6, 2]]);
  });

  // Les cas ci-dessous sont ceux qui ont produit un niveau NaN ou un vainqueur incohérent
  // lors de l'audit du 2026-08-10 : chacun passait jusqu'ici jusqu'à l'écriture en base.
  rejects('un score non numérique (produisait un niveau NaN, contagieux aux adversaires)', [['a', 'b']]);
  rejects('une manche à une seule valeur (même NaN que ci-dessus)', [[6]]);
  rejects('une manche à trois valeurs', [[6, 4, 2]]);
  rejects('un nombre de jeux au-delà de la grille (999)', [[999, 0]]);
  rejects('un nombre de jeux négatif (le perdant déclaré gagnait les points)', [[-5, 3]]);
  rejects('une manche nulle (vainqueur arbitraire, aucun effet sur le niveau)', [[6, 6]]);
  rejects('un score décimal', [[6.5, 4]]);

  // Le 3e set du padel se joue le plus souvent en super tie-break (10 points, 2 d'écart).
  // La base en portait DÉJÀ (`to-confirm-demo-2` : [[3,6],[7,5],[10,8]]) avant ce filtre.
  it('accepte un super tie-break en dernière manche', () => {
    expect(validateMatchSets([[3, 6], [7, 5], [10, 8]])).toEqual([[3, 6], [7, 5], [10, 8]]);
  });
  it('accepte un super tie-break prolongé (2 points d écart au-delà de 10)', () => {
    expect(validateMatchSets([[6, 4], [4, 6], [15, 13]])).toEqual([[6, 4], [4, 6], [15, 13]]);
  });
  rejects('un super tie-break AILLEURS qu en dernière manche', [[10, 8], [6, 4]]);
  rejects('un super tie-break absurde (au-delà de 30)', [[6, 4], [4, 6], [40, 2]]);
  rejects('plus de 3 manches', [[6, 0], [6, 0], [6, 0], [6, 0]]);
  rejects('une liste vide', []);
  rejects('une manche qui n est pas un tableau', [42]);
  rejects('une manche nulle littérale', [null]);
  rejects('autre chose qu un tableau', 'ok');
  rejects('un tableau absent', undefined);
});

// ⚠️ Règle du 2026-08-12 : 2 ou 3 manches, et une équipe en gagne
// STRICTEMENT plus que l'autre — donc 2-0 ou 2-1, jamais autre chose. Elle remplace le
// minimum d'une manche et le vainqueur par convention à égalité de manches.
describe('validateMatchSets — 2 ou 3 manches, vainqueur strict', () => {
  it('refuse un match d une seule manche (même un super tie-break)', () => {
    expect(() => validateMatchSets([[10, 8]])).toThrow('VALIDATION_ERROR');
  });

  it('refuse deux manches partagées : personne n a gagné', () => {
    expect(() => validateMatchSets([[6, 4], [3, 6]])).toThrow('VALIDATION_ERROR');
  });

  it('accepte 2-0', () => {
    expect(validateMatchSets([[6, 3], [6, 4]])).toEqual([[6, 3], [6, 4]]);
  });

  it('accepte 2-1', () => {
    expect(validateMatchSets([[6, 2], [4, 6], [10, 7]])).toEqual([[6, 2], [4, 6], [10, 7]]);
  });
});

// ⚠️ La bande morte 8-9 en dernière manche supposait qu'un décisif final soit toujours en
// 10 points. Un décisif en 7 points se gagne à deux points d'écart : 8-6 et 9-7 sont des
// scores légitimes, refusés en silence jusqu'ici.
describe('validateMatchSets — la dernière manche va de 0 à 30, sans trou', () => {
  it('accepte un jeu décisif final en 7 points gagné 9-7', () => {
    expect(validateMatchSets([[6, 4], [3, 6], [9, 7]])).toEqual([[6, 4], [3, 6], [9, 7]]);
  });

  it('accepte 8-6, qui tombait dans l ancienne bande morte', () => {
    expect(validateMatchSets([[6, 4], [3, 6], [8, 6]])).toEqual([[6, 4], [3, 6], [8, 6]]);
  });

  it('accepte un super tie-break à 10-8', () => {
    expect(validateMatchSets([[6, 4], [3, 6], [10, 8]])).toEqual([[6, 4], [3, 6], [10, 8]]);
  });

  it('refuse 31 en dernière manche', () => {
    expect(() => validateMatchSets([[6, 4], [3, 6], [31, 29]])).toThrow('VALIDATION_ERROR');
  });

  // ⚠️ 2026-08-16 : le plafond d'une manche ordinaire passe de 7 à 9, pour que le pavé et le
  // clavier proposent les mêmes chiffres — un `9` refusé en silence était pire que le score
  // improbable qu'il autorise. Les remparts qui comptent (entiers, pas d'égalité, vainqueur
  // strict, 2 ou 3 manches) sont ailleurs.
  it('une manche ORDINAIRE accepte 9 jeux', () => {
    expect(validateMatchSets([[9, 7], [6, 4]])).toEqual([[9, 7], [6, 4]]);
  });

  it('une manche ORDINAIRE reste bornée à 9 : un décisif en 1re manche est refusé', () => {
    expect(() => validateMatchSets([[10, 8], [6, 4]])).toThrow('VALIDATION_ERROR');
  });
});

/**
 * « 1-0 / 1-0 » était un score ACCEPTÉ : deux manches, un vainqueur strict, des bornes
 * respectées — et un résultat qui n'existe dans aucun format de padel. Il comptait pour le
 * niveau comme un vrai match. Le plancher est à 4 jeux : c'est le format le plus court qui se
 * joue (manches en 4 jeux, FFT), et un jeu décisif final se gagne en 7 ou 10 points, donc bien
 * au-dessus.
 * ⚠️ Le rejeu ne re-juge PAS l'historique (`isReplayableSets` ne contrôle que la forme) : les
 * scores déjà stockés sous ce plancher — 2 manches sur 180 matchs en base dev — restent
 * intacts dans les niveaux qu'ils ont produits.
 */
describe('validateMatchSets — une manche se gagne', () => {
  it('refuse « 1-0 / 1-0 », qui n est un score dans aucun format', () => {
    expect(() => validateMatchSets([[1, 0], [1, 0]])).toThrow('VALIDATION_ERROR');
  });

  it('refuse une manche gagnée sous le plancher, même au milieu d un match valide', () => {
    expect(() => validateMatchSets([[6, 4], [3, 1], [6, 2]])).toThrow('VALIDATION_ERROR');
  });

  it('accepte le format court : une manche gagnée 4-2', () => {
    expect(validateMatchSets([[4, 2], [4, 1]])).toEqual([[4, 2], [4, 1]]);
  });

  it('accepte un jeu décisif final en 7 points (7-5)', () => {
    expect(validateMatchSets([[6, 4], [3, 6], [7, 5]])).toEqual([[6, 4], [3, 6], [7, 5]]);
  });
});
