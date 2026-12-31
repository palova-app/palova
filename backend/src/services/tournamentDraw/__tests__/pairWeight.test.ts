import { MAX_RANK_POINTS, comparePairWeight, pairWeight, validateRankPoints } from '../pairWeight';

describe('pairWeight', () => {
  it('additionne les rangs des deux joueurs', () => {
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

});

describe('comparePairWeight', () => {
  it('le plus petit poids passe devant, sans poids en dernier', () => {
    expect([152173, null, 90759, 162360].sort(comparePairWeight)).toEqual([90759, 152173, 162360, null]);
    expect(comparePairWeight(null, null)).toBe(0);
  });
});

describe('validateRankPoints', () => {
  it('accepte null et un entier dans les bornes', () => {
    expect(validateRankPoints(null)).toBeNull();
    expect(validateRankPoints(1)).toBe(1);
    // Rang réel relevé sur Ten'Up, refusé quand la borne était à 100 000.
    expect(validateRankPoints(125328)).toBe(125328);
    expect(validateRankPoints(MAX_RANK_POINTS)).toBe(MAX_RANK_POINTS);
  });

  it('refuse zéro, un négatif, un non-entier ou un dépassement', () => {
    expect(() => validateRankPoints(0)).toThrow('VALIDATION_ERROR');
    expect(() => validateRankPoints(-1)).toThrow('VALIDATION_ERROR');
    expect(() => validateRankPoints(12.5)).toThrow('VALIDATION_ERROR');
    expect(() => validateRankPoints(MAX_RANK_POINTS + 1)).toThrow('VALIDATION_ERROR');
  });
});
