import { MAX_RANK_POINTS, pairWeight, validateRankPoints } from '../pairWeight';

describe('pairWeight', () => {
  it('additionne les points des deux joueurs', () => {
    expect(pairWeight(1450, 1620, null)).toBe(3070);
  });

  it('ignore le poids manuel dès que les deux classements sont là', () => {
    expect(pairWeight(1450, 1620, 42)).toBe(3070);
  });

  it('retombe sur le poids manuel si un classement manque', () => {
    expect(pairWeight(1450, null, 42)).toBe(42);
    expect(pairWeight(null, 1620, 42)).toBe(42);
    expect(pairWeight(null, null, 42)).toBe(42);
  });

  it('rend null quand il n\'y a ni les deux classements ni poids manuel', () => {
    expect(pairWeight(1450, null, null)).toBeNull();
    expect(pairWeight(null, null, null)).toBeNull();
  });

  it('traite zéro comme une valeur, pas comme une absence', () => {
    expect(pairWeight(0, 0, 99)).toBe(0);
  });
});

describe('validateRankPoints', () => {
  it('accepte null et un entier dans les bornes', () => {
    expect(validateRankPoints(null)).toBeNull();
    expect(validateRankPoints(0)).toBe(0);
    expect(validateRankPoints(MAX_RANK_POINTS)).toBe(MAX_RANK_POINTS);
  });

  it('refuse un négatif, un non-entier ou un dépassement', () => {
    expect(() => validateRankPoints(-1)).toThrow('VALIDATION_ERROR');
    expect(() => validateRankPoints(12.5)).toThrow('VALIDATION_ERROR');
    expect(() => validateRankPoints(MAX_RANK_POINTS + 1)).toThrow('VALIDATION_ERROR');
  });
});
