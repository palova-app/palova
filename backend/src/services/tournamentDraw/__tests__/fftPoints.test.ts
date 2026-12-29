import { fftPoints, hasPointsTable, winnerPoints, _setPointsTables, type PointsTable } from '../fftPoints';
import { FFT_POINTS_TABLES } from '../fftPointsTables';
import {
  isKnownCategory, isTournamentCategory, validateTournamentCategory,
  CATEGORY_WINNER_POINTS, TOURNAMENT_CATEGORY_ORDER, RETIRED_CATEGORIES,
} from '../tournamentCategory';

/**
 * Table d'essai — elle ne prétend PAS être le barème FFT, elle sert à prouver la
 * mécanique de lecture (tranches d'effectif, bandes de places, repli de genre).
 * Le vrai barème se remplit dans `POINTS_TABLES`, cf. l'en-tête de `fftPoints.ts`.
 */
const FIXTURE: PointsTable = {
  brackets: [8, 16, Infinity],
  rows: [
    { from: 1, to: 1, points: [25, 25, 25] },
    { from: 2, to: 2, points: [20, 20, 21] },
    { from: 3, to: 4, points: [15, 15, 17] },
    { from: 5, to: 8, points: [5, 9, 12] },
    { from: 9, to: 16, points: [null, 3, 6] },
  ],
};

describe('le registre des catégories', () => {
  it('propose les huit catégories en vigueur, du P25 au P3000', () => {
    expect(TOURNAMENT_CATEGORY_ORDER).toEqual(['P25', 'P50', 'P100', 'P250', 'P500', 'P1000', 'P2000', 'P3000']);
  });

  it('donne à chaque catégorie les points de son propre nom', () => {
    for (const k of TOURNAMENT_CATEGORY_ORDER) {
      expect(CATEGORY_WINNER_POINTS[k]).toBe(Number(k.slice(1)));
    }
  });

  it('ne propose plus le P1500 mais sait encore le lire', () => {
    expect(RETIRED_CATEGORIES).toContain('P1500');
    expect(isTournamentCategory('P1500')).toBe(false);
    expect(isKnownCategory('P1500')).toBe(true);
    // Un tournoi enregistré avant le retrait doit pouvoir être réenregistré tel quel.
    expect(validateTournamentCategory('P1500')).toBe('P1500');
  });

  it('refuse une catégorie inconnue au lieu de l’écrire telle quelle', () => {
    expect(() => validateTournamentCategory('P42')).toThrow('VALIDATION_ERROR');
    expect(() => validateTournamentCategory('')).toThrow('VALIDATION_ERROR');
    expect(() => validateTournamentCategory(250)).toThrow('VALIDATION_ERROR');
  });

  it('accepte une catégorie entourée d’espaces et la rend propre', () => {
    expect(validateTournamentCategory('  P100 ')).toBe('P100');
  });
});

describe('winnerPoints', () => {
  it('répond sans aucune table, la catégorie portant son barème', () => {
    expect(winnerPoints('P250')).toBe(250);
    expect(winnerPoints('P3000')).toBe(3000);
  });

  it('rend null hors catégorie en vigueur', () => {
    expect(winnerPoints('P1500')).toBeNull();
    expect(winnerPoints('n’importe quoi')).toBeNull();
  });
});

/**
 * ⚠️ Les valeurs ci-dessous sont relevées du **Guide de la compétition padel 2027, CHAPITRE II**
 * (FFT, MAJ juillet 2026), pages 29 à 34. Elles ne se « corrigent » pas : si un test rougit,
 * c'est la table qui a changé, et il faut retélécharger le chapitre, pas ajuster le test.
 */
describe('fftPoints — le barème officiel', () => {
  it('le vainqueur marque les points de sa catégorie, quel que soit l’effectif', () => {
    for (const n of [4, 8, 12, 16, 20, 24, 28, 40]) {
      expect(fftPoints('P25', 'MEN', n, 1)).toBe(25);
      expect(fftPoints('P100', 'MEN', n, 1)).toBe(100);
      expect(fftPoints('P250', 'MEN', n, 1)).toBe(250);
    }
    expect(fftPoints('P500', 'MEN', 32, 1)).toBe(500);
    expect(fftPoints('P1000', 'WOMEN', 24, 1)).toBe(1000);
    expect(fftPoints('P2000', 'MEN', 32, 1)).toBe(2000);
    expect(fftPoints('P3000', 'MEN', 32, 1)).toBe(3000);
  });

  it('un P25 : le finaliste vaut 20 à huit paires, 22 au-delà de dix-sept', () => {
    expect(fftPoints('P25', 'MEN', 8, 2)).toBe(20);
    expect(fftPoints('P25', 'MEN', 12, 2)).toBe(20);
    expect(fftPoints('P25', 'MEN', 20, 2)).toBe(22);
    expect(fftPoints('P25', 'MEN', 40, 2)).toBe(22);
  });

  it('le barème est RANG PAR RANG, pas par bande', () => {
    // Le 4ᵉ et le 5ᵉ n'ont pas les mêmes points — c'était mon erreur de modèle initiale.
    expect(fftPoints('P25', 'MEN', 8, 4)).toBe(9);
    expect(fftPoints('P25', 'MEN', 8, 5)).toBe(6);
    expect(fftPoints('P250', 'MEN', 16, 4)).not.toBe(fftPoints('P250', 'MEN', 16, 5));
  });

  it('une place qui n’existe pas à cet effectif ne vaut RIEN, pas zéro', () => {
    // 9ᵉ place dans un tableau de 8 paires : la place n'existe pas.
    expect(fftPoints('P25', 'MEN', 8, 9)).toBeNull();
    expect(fftPoints('P25', 'MEN', 12, 9)).toBe(4);
  });

  it('la dernière ligne couvre « et au-delà »', () => {
    // P2000 : 32ᵉ et plus → 60 points. Un tableau de 50 paires y range ses derniers.
    expect(fftPoints('P2000', 'MEN', 50, 32)).toBe(60);
    expect(fftPoints('P2000', 'MEN', 50, 48)).toBe(60);
  });

  it('dames et messieurs n’ont pas la même table au-dessus du P250', () => {
    // Les dames s'arrêtent au 25ᵉ rang, les messieurs au 32ᵉ — et les valeurs diffèrent
    // dès le 6ᵉ.
    expect(fftPoints('P500', 'WOMEN', 24, 6)).toBe(275);
    expect(fftPoints('P500', 'MEN', 24, 6)).toBe(290);
    expect(fftPoints('P1000', 'WOMEN', 24, 6)).toBe(550);
    expect(fftPoints('P1000', 'MEN', 24, 6)).toBe(580);
  });

  it('P1000 vaut le double du P500, P3000 une fois et demie le P2000', () => {
    // Recoupement du document : les deux colonnes y figurent en clair, et la dérivation
    // est vérifiée à la génération.
    for (const rank of [1, 5, 12, 20]) {
      expect(fftPoints('P1000', 'MEN', 32, rank)).toBe(fftPoints('P500', 'MEN', 32, rank)! * 2);
      expect(fftPoints('P3000', 'MEN', 32, rank)).toBe(fftPoints('P2000', 'MEN', 32, rank)! * 1.5);
    }
  });

  it('les points ne remontent jamais quand le rang descend', () => {
    for (const cat of ['P25', 'P50', 'P100', 'P250', 'P500', 'P1000', 'P2000', 'P3000']) {
      let prev = Infinity;
      for (let rank = 1; rank <= 32; rank++) {
        const p = fftPoints(cat, 'MEN', 28, rank);
        if (p == null) continue;
        expect(p).toBeLessThanOrEqual(prev);
        prev = p;
      }
    }
  });

  it('les huit catégories ont leur table', () => {
    for (const cat of ['P25', 'P50', 'P100', 'P250', 'P500', 'P1000', 'P2000', 'P3000']) {
      expect(hasPointsTable(cat, 'MEN')).toBe(true);
      expect(hasPointsTable(cat, 'WOMEN')).toBe(true);
    }
    expect(hasPointsTable('P1500', 'MEN')).toBe(false);
  });

  it('refuse les entrées aberrantes sans jeter', () => {
    expect(fftPoints('P25', 'MEN', 12, 0)).toBeNull();
    expect(fftPoints('P25', 'MEN', 12, 1.5)).toBeNull();
    expect(fftPoints('P25', 'MEN', 0, 1)).toBeNull();
    expect(fftPoints('P1500', 'MEN', 12, 1)).toBeNull();
  });
});

describe('fftPoints — mécanique de lecture', () => {
  let restore = () => {};
  afterEach(() => restore());

  it('choisit la colonne par le nombre de paires', () => {
    restore = _setPointsTables({ P25: { ALL: FIXTURE } });
    expect(fftPoints('P25', 'MEN', 8, 2)).toBe(20);   // tranche 1 (≤ 8)
    expect(fftPoints('P25', 'MEN', 16, 2)).toBe(20);  // tranche 2 (≤ 16)
    expect(fftPoints('P25', 'MEN', 17, 2)).toBe(21);  // tranche « et au-delà »
  });

  it('lit une bande de places quand la table en déclare une', () => {
    restore = _setPointsTables({ P25: { ALL: FIXTURE } });
    expect(fftPoints('P25', 'MEN', 24, 3)).toBe(17);
    expect(fftPoints('P25', 'MEN', 24, 4)).toBe(17);
    expect(fftPoints('P25', 'MEN', 24, 5)).toBe(12);
  });

  it('rend null pour une place hors de toute bande', () => {
    restore = _setPointsTables({ P25: { ALL: FIXTURE } });
    expect(fftPoints('P25', 'MEN', 24, 17)).toBeNull();
  });

  it('préfère la table du genre à la table commune', () => {
    const dames: PointsTable = { brackets: [Infinity], rows: [{ from: 1, to: 1, points: [999] }] };
    restore = _setPointsTables({ P500: { ALL: FIXTURE, WOMEN: dames } });
    expect(fftPoints('P500', 'WOMEN', 12, 1)).toBe(999);
    expect(fftPoints('P500', 'MEN', 12, 1)).toBe(25); // retombe sur ALL
    expect(hasPointsTable('P500', 'MIXED')).toBe(true);
  });

  it('sans table, rend null — et ne dit surtout pas zéro', () => {
    restore = _setPointsTables({});
    expect(fftPoints('P25', 'MEN', 12, 1)).toBeNull();
    expect(hasPointsTable('P25', 'MEN')).toBe(false);
  });

  it('remet bien les vraies tables après chaque essai', () => {
    // Garde du dispositif lui-même : sans ça, un test d'essai empoisonnerait les suivants.
    expect(fftPoints('P25', 'MEN', 8, 1)).toBe(25);
    expect(hasPointsTable('P3000', 'MEN')).toBe(true);
  });
});

describe('les tables générées', () => {
  it('portent les huit catégories en vigueur, et aucune retirée', () => {
    expect(Object.keys(FFT_POINTS_TABLES).sort())
      .toEqual(['P100', 'P1000', 'P2000', 'P25', 'P250', 'P3000', 'P50', 'P500']);
  });

  it('les tables à tranches ont les sept tranches fédérales', () => {
    for (const cat of ['P25', 'P50', 'P100', 'P250'] as const) {
      expect(FFT_POINTS_TABLES[cat]!.ALL!.brackets).toEqual([8, 12, 16, 20, 24, 28, Infinity]);
    }
  });

  it('au-dessus du P250, l’effectif n’entre plus en compte', () => {
    for (const cat of ['P500', 'P1000', 'P2000', 'P3000'] as const) {
      for (const table of Object.values(FFT_POINTS_TABLES[cat]!)) {
        expect(table.brackets).toEqual([Infinity]);
      }
    }
  });

  it('chaque ligne porte autant de valeurs que de tranches', () => {
    for (const byGender of Object.values(FFT_POINTS_TABLES)) {
      for (const table of Object.values(byGender)) {
        for (const row of table.rows) expect(row.points).toHaveLength(table.brackets.length);
      }
    }
  });
});
