import { monthKeys, monthLabel } from '../insights/months';

describe('monthKeys', () => {
  /**
   * ⚠️ Fenêtre CONTIGUË : deux barres voisines qui seraient juin et décembre feraient lire le
   * creux de l'été comme une continuité. Les mois sans données se comblent à zéro chez
   * l'appelant, ils ne se sautent jamais.
   */
  it('rend 12 mois consecutifs finissant au mois courant', () => {
    const keys = monthKeys(new Date('2026-09-13T12:00:00Z'), 12, 'Europe/Paris');
    expect(keys).toHaveLength(12);
    expect(keys[0]).toBe('2025-10');
    expect(keys[11]).toBe('2026-09');
  });

  it('traverse le changement d annee', () => {
    expect(monthKeys(new Date('2026-02-01T12:00:00Z'), 3, 'Europe/Paris'))
      .toEqual(['2025-12', '2026-01', '2026-02']);
  });

  // ⚠️ Le mois se décide au fuseau DU CLUB : le 1er septembre à 00h30 à Paris est encore le
  // 31 août en UTC, et la barre tomberait dans le mois précédent.
  it('borne le mois au fuseau du club', () => {
    expect(monthKeys(new Date('2026-08-31T23:00:00Z'), 1, 'Europe/Paris')).toEqual(['2026-09']);
    expect(monthKeys(new Date('2026-08-31T23:00:00Z'), 1, 'UTC')).toEqual(['2026-08']);
  });

  it('rend un tableau vide si on ne demande rien', () => {
    expect(monthKeys(new Date('2026-09-13T12:00:00Z'), 0, 'Europe/Paris')).toEqual([]);
  });
});

describe('monthLabel', () => {
  it('libelle en francais court', () => {
    expect(monthLabel('2026-09')).toBe('sept.');
    expect(monthLabel('2026-01')).toBe('janv.');
  });
});
