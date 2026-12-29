import { mascotForTier, MASCOT_POSES } from '@/lib/level/levelMascot';

describe('mascotForTier', () => {
  // ⚠️ LE test de ce module. Le serveur envoie `level` ET `tier` ensemble
  // (`namedTier(level)`) : ré-arrondir le nombre côté client ferait de ce module un jumeau du
  // backend, libre de dériver — on lirait « Confirmé » à côté du dessin d'Avancé.
  it('part du NOM du palier, pas du nombre', () => {
    expect(mascotForTier('Confirmé', 5.4)).toBe(5);
    expect(mascotForTier('Confirmé', 999)).toBe(5);
    expect(mascotForTier('Débutant', 8)).toBe(1);
  });

  it('couvre les huit paliers', () => {
    const names = ['Débutant', 'Perfectionnement', 'Élémentaire', 'Intermédiaire',
      'Confirmé', 'Avancé', 'Expert', 'Élite'];
    expect(names.map((n) => mascotForTier(n))).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  // Le repli ne sert QUE le palier inconnu (payload ancien ou tronqué) : mieux vaut un dessin
  // approché que pas de dessin du tout.
  it('palier inconnu : repli sur le nombre arrondi et borné', () => {
    expect(mascotForTier('Padawan', 5.4)).toBe(5);
    expect(mascotForTier(null, 0)).toBe(1);
    expect(mascotForTier(undefined, 42)).toBe(8);
    expect(mascotForTier('', NaN)).toBe(1);
    expect(mascotForTier(null, null)).toBe(1);
  });

  it('une pose par palier, toutes distinctes', () => {
    expect(MASCOT_POSES).toHaveLength(8);
    expect(new Set(MASCOT_POSES).size).toBe(8);
  });
});
