import { emptyGrid, applyDigit, backspace, gridToSets, setWinner, nextCursor, keypadValues, applyKey, gridBlocker, type Grid } from '@/lib/match/scoreGrid';
import { MAX_GAMES_PER_SET } from '@/lib/match/match';

/**
 * La 3e manche du padel se joue le plus souvent en super tie-break (10 points). Le pavé doit
 * donc y proposer au-delà de 7 — sinon le score est tout simplement INSAISISSABLE, alors que le
 * serveur l'accepte et que la base en porte déjà.
 */
describe('keypadValues', () => {
  const rempli = (...cells: (number | null)[]): Grid => {
    const g = emptyGrid();
    cells.forEach((v, i) => { g[i] = v; });
    return g;
  };

  it('propose 0 à 9 quand une manche PLUS LOIN est déjà entamée', () => {
    expect(keypadValues(0, rempli(null, null, null, null, 6, null))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(keypadValues(3, rempli(6, 4, 3, null, 6, null))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  // ⚠️ Le pavé court était une COPIE littérale de `MAX_GAMES_PER_SET`, que rien ne reliait à la
  // constante — c'est ce qui l'a laissé à 7 pendant que le plafond bougeait. Il en est désormais
  // dérivé : ce test garde la dérivation, pas la valeur.
  it('le pavé court est dérivé du plafond d une manche ordinaire', () => {
    const court = keypadValues(0, rempli(null, null, null, null, 6, null));
    expect(court[court.length - 1]).toBe(MAX_GAMES_PER_SET);
  });

  it('monte jusqu au décisif sur la 3e manche', () => {
    expect(keypadValues(4, rempli(6, 4, 3, 6))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(keypadValues(5, rempli(6, 4, 3, 6, 10))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  // ⚠️ Le pavé décidait « dernière manche » par la LIGNE de la grille (cases 4 et 5), alors que
  // les deux validateurs décident par la position dans le tableau (`i === sets.length - 1`).
  // Un décisif en 2e manche était donc refusé par le pavé et accepté par le serveur.
  it('propose le décisif sur la 2e manche tant que la 3e est vide', () => {
    expect(keypadValues(2, rempli(6, 4))).toContain(10);
    expect(keypadValues(3, rempli(6, 4, 10))).toContain(10);
  });

  // ⚠️ Trou introduit le 2026-08-12 et non propagé : depuis que la règle exige 2 ou 3 manches,
  // une 1re manche ne peut PLUS JAMAIS être la dernière du tableau soumis. Son plafond est donc
  // 9, définitivement. Le pavé y proposait encore 10-12 → on pouvait taper 10 et voir
  // « Enregistrer » rester gris sans un mot.
  it('ne propose JAMAIS le décisif sur la 1re manche, même grille vide', () => {
    expect(keypadValues(0, emptyGrid())).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(keypadValues(1, emptyGrid())).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(keypadValues(0, rempli(6))).not.toContain(10);
  });

  it('hors grille : garde le pavé court plutôt que de disparaître', () => {
    expect(keypadValues(-1, emptyGrid())).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
});

it('un super tie-break se saisit et ressort tel quel', () => {
  let g = emptyGrid();
  for (const [i, v] of [[0, 6], [1, 4], [2, 4], [3, 6], [4, 10], [5, 8]] as const) g = applyDigit(g, i, v).grid;
  expect(gridToSets(g)).toEqual([[6, 4], [4, 6], [10, 8]]);
  expect(setWinner(g, 2)).toBe(1);
});

// Enchaîne des chiffres depuis le curseur 0 et renvoie l'état final.
function typeAll(digits: number[]) {
  let grid = emptyGrid();
  let cursor = 0;
  for (const d of digits) { const r = applyDigit(grid, cursor, d); grid = r.grid; cursor = r.cursor; }
  return { grid, cursor };
}

it('applyDigit remplit la case active et avance le curseur', () => {
  const r = applyDigit(emptyGrid(), 0, 6);
  expect(r.grid[0]).toBe(6);
  expect(r.cursor).toBe(1);
});

it('gridToSets ne renvoie que les sets aux deux cases remplies', () => {
  let g = applyDigit(emptyGrid(), 0, 6).grid; // s0 Éq.1 = 6, Éq.2 vide
  expect(gridToSets(g)).toEqual([]);
  g = applyDigit(g, 1, 4).grid;
  expect(gridToSets(g)).toEqual([[6, 4]]);
});

it('un score 6-4 6-3 remplit deux sets et saute le set 3 (2-0)', () => {
  const { grid, cursor } = typeAll([6, 4, 6, 3]);
  expect(gridToSets(grid)).toEqual([[6, 4], [6, 3]]);
  expect(cursor).toBe(-1);
});

it('à 1-1 le curseur avance vers le set 3', () => {
  const { cursor } = typeAll([6, 4, 4, 6]);
  expect(cursor).toBe(4); // set 3, Éq.1
});

it('setWinner donne le vainqueur d\'un set complet', () => {
  const { grid } = typeAll([6, 4]);
  expect(setWinner(grid, 0)).toBe(1);
  expect(setWinner(grid, 1)).toBeNull();
});

it('nextCursor plafonne à -1 en fin de grille', () => {
  const g = emptyGrid();
  expect(nextCursor(g, 5)).toBe(-1);
});

it('backspace efface la case active si elle est remplie', () => {
  const r = backspace([6, null, null, null, null, null], 0);
  expect(r.grid[0]).toBeNull();
  expect(r.cursor).toBe(0);
});

it('backspace recule et efface la dernière case remplie si la case active est vide', () => {
  const { grid, cursor } = typeAll([6, 4]); // curseur 2 (vide)
  const r = backspace(grid, cursor);
  expect(r.grid[1]).toBeNull(); // s0 Éq.2 effacée
  expect(r.cursor).toBe(1);
});

/**
 * Le clavier ne redéfinit rien : il écrit dans la même grille que le pavé. Sa seule difficulté est
 * le MULTI-CHIFFRE — `applyDigit` avance après chaque chiffre, donc « 1 » puis « 0 » remplirait
 * deux cases au lieu d'écrire 10.
 *
 * Regle, sans aucun minuteur : le curseur n'avance que si la valeur ne peut plus grandir.
 */
describe('applyKey', () => {
  const g = (...cells: (number | null)[]): Grid => {
    const grid = emptyGrid();
    cells.forEach((v, i) => { grid[i] = v; });
    return grid;
  };

  it('un chiffre écrit dans la case active et avance', () => {
    const r = applyKey(emptyGrid(), 0, false, '6');
    expect(r.grid[0]).toBe(6);
    expect(r.cursor).toBe(1);
    expect(r.pending).toBe(false);
    expect(r.handled).toBe(true);
  });

  it('une case ORDINAIRE ne retient jamais le curseur : tout chiffre avance', () => {
    for (const d of ['0', '1', '2', '3', '9']) {
      expect(applyKey(emptyGrid(), 0, false, d).pending).toBe(false);
    }
  });

  it('une case DÉCISIVE retient 1, 2 et 3 — ils peuvent encore grandir', () => {
    const base = g(6, 4, null, null, null, null); // curseur 2 = S2, S3 vide ⇒ décisive
    expect(applyKey(base, 2, false, '1').pending).toBe(true);
    expect(applyKey(base, 2, false, '2').pending).toBe(true);
    expect(applyKey(base, 2, false, '3').pending).toBe(true);
    expect(applyKey(base, 2, false, '0').pending).toBe(false);
    expect(applyKey(base, 2, false, '4').pending).toBe(false);
    expect(applyKey(base, 2, false, '9').pending).toBe(false);
  });

  it('un second chiffre complète la case retenue : 1 puis 0 donne 10', () => {
    const base = g(6, 4, null, null, null, null);
    const un = applyKey(base, 2, false, '1');
    expect(un.grid[2]).toBe(1);
    expect(un.cursor).toBe(2); // retenu
    const dix = applyKey(un.grid, un.cursor, un.pending, '0');
    expect(dix.grid[2]).toBe(10);
    expect(dix.cursor).toBe(3);
    expect(dix.pending).toBe(false);
  });

  it('le clavier atteint le vrai plafond de 30, que le pavé n offre pas', () => {
    const base = g(6, 4, null, null, null, null);
    const un = applyKey(base, 2, false, '1');
    const quinze = applyKey(un.grid, un.cursor, un.pending, '5');
    expect(quinze.grid[2]).toBe(15);
  });

  it('un second chiffre qui dépasse le plafond REMPLACE au lieu d étendre', () => {
    const base = g(6, 4, null, null, null, null);
    const trois = applyKey(base, 2, false, '3');
    const cinq = applyKey(trois.grid, trois.cursor, trois.pending, '5'); // 35 > 30
    expect(cinq.grid[2]).toBe(5);
    expect(cinq.cursor).toBe(3);
  });

  it('sans retenue, un chiffre REMPLACE une case déjà remplie (clic pour corriger)', () => {
    const r = applyKey(g(6, 4), 1, false, '7');
    expect(r.grid[1]).toBe(7);
  });

  it('Backspace se comporte comme la touche ⌫ et lève la retenue', () => {
    const r = applyKey(g(6, 4), 2, true, 'Backspace');
    expect(r.grid[1]).toBeNull();
    expect(r.cursor).toBe(1);
    expect(r.pending).toBe(false);
    expect(r.handled).toBe(true);
  });

  it('les flèches déplacent le curseur et valident une case retenue', () => {
    expect(applyKey(emptyGrid(), 2, true, 'ArrowRight')).toMatchObject({ cursor: 3, pending: false });
    expect(applyKey(emptyGrid(), 2, false, 'ArrowLeft')).toMatchObject({ cursor: 1 });
    expect(applyKey(emptyGrid(), 5, false, 'ArrowRight').cursor).toBe(5); // borné
    expect(applyKey(emptyGrid(), 0, false, 'ArrowLeft').cursor).toBe(0);  // borné
  });

  it('flèche gauche depuis une grille terminée revient sur la dernière case', () => {
    expect(applyKey(g(6, 4, 6, 3), -1, false, 'ArrowLeft').cursor).toBe(5);
  });

  it('une touche étrangère n est pas traitée : le composant laisse passer', () => {
    const r = applyKey(emptyGrid(), 0, false, 'a');
    expect(r.handled).toBe(false);
    expect(r.grid).toEqual(emptyGrid());
  });

  it('un chiffre hors grille ne fait rien', () => {
    expect(applyKey(g(6, 4, 6, 3), -1, false, '6').handled).toBe(false);
  });
});

/**
 * Une grille peut être invalide sans qu'aucune FRAPPE ne l'ait été. Le bouton grisait alors sans
 * rien dire — un geste qui ne fait rien est pire qu'un geste absent.
 */
describe('gridBlocker', () => {
  const g = (...cells: (number | null)[]): Grid => {
    const grid = emptyGrid();
    cells.forEach((v, i) => { grid[i] = v; });
    return grid;
  };

  it('se tait sur une grille vierge : rien n a encore été tenté', () => {
    expect(gridBlocker(emptyGrid())).toBeNull();
  });

  it('se tait sur un score enregistrable', () => {
    expect(gridBlocker(g(6, 4, 6, 3))).toBeNull();
  });

  it('signale une manche à moitié remplie', () => {
    expect(gridBlocker(g(6))).toBe('Remplis les deux cases de la manche.');
  });

  it('signale une manche à égalité', () => {
    expect(gridBlocker(g(6, 6))).toBe('Une manche ne peut pas être à égalité.');
  });

  it('signale qu une seule manche ne fait pas un match', () => {
    expect(gridBlocker(g(6, 4))).toBe('Il faut au moins deux manches.');
  });

  it('signale l absence de vainqueur à une manche partout', () => {
    expect(gridBlocker(g(6, 4, 4, 6))).toBe('Il faut un vainqueur : 2-0 ou 2-1.');
  });

  // « 1-0 / 1-0 » a un vainqueur strict et des bornes valides : sans message dédié, le bouton
  // grisait en annonçant « Il faut un vainqueur », alors qu'il y en a un.
  it('signale une manche gagnée sous le plancher de jeux', () => {
    expect(gridBlocker(g(1, 0, 1, 0))).toBe('Une manche se gagne en 4 jeux au moins.');
  });
});
