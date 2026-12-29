import fs from 'fs';
import path from 'path';
import {
  TOURNAMENT_CATEGORY_ORDER, RETIRED_CATEGORIES, CATEGORY_WINNER_POINTS,
  isTournamentCategory, categoryOptions,
} from '@/lib/tournament/tournamentCategory';

const backendSrc = () => fs.readFileSync(
  path.join(__dirname, '..', '..', '..', '..', 'backend', 'src', 'services', 'tournamentDraw', 'tournamentCategory.ts'),
  'utf8',
);

describe('TOURNAMENT_CATEGORY_ORDER', () => {
  it('liste les huit catégories en vigueur, du P25 au P3000', () => {
    expect(TOURNAMENT_CATEGORY_ORDER).toEqual(['P25', 'P50', 'P100', 'P250', 'P500', 'P1000', 'P2000', 'P3000']);
  });

  it('ne propose plus le P1500, retiré du calendrier fédéral', () => {
    expect(TOURNAMENT_CATEGORY_ORDER).not.toContain('P1500');
    expect(RETIRED_CATEGORIES).toContain('P1500');
  });

  it('donne à chaque catégorie les points de son propre nom', () => {
    for (const k of TOURNAMENT_CATEGORY_ORDER) expect(CATEGORY_WINNER_POINTS[k]).toBe(Number(k.slice(1)));
  });
});

describe('alignement avec le registre backend', () => {
  it('porte exactement les mêmes catégories que le backend', () => {
    const union = backendSrc().match(/export type TournamentCategoryKey =([\s\S]*?);/);
    expect(union).not.toBeNull();
    const backendKeys = [...union![1].matchAll(/'(P\d+)'/g)].map((m) => m[1]).sort();
    expect(backendKeys).toHaveLength(8);
    expect([...TOURNAMENT_CATEGORY_ORDER].sort()).toEqual(backendKeys);
  });

  it('porte les mêmes catégories retirées que le backend', () => {
    const line = backendSrc().match(/RETIRED_CATEGORIES[^=]*=\s*\[([^\]]*)\]/);
    expect(line).not.toBeNull();
    const backendRetired = [...line![1].matchAll(/'(P\d+)'/g)].map((m) => m[1]).sort();
    expect([...RETIRED_CATEGORIES].sort()).toEqual(backendRetired);
  });
});

describe('categoryOptions', () => {
  it('ne propose que les catégories en vigueur par défaut', () => {
    expect(categoryOptions()).toEqual([...TOURNAMENT_CATEGORY_ORDER]);
    expect(categoryOptions('P100')).toEqual([...TOURNAMENT_CATEGORY_ORDER]);
  });

  it('garde la catégorie retirée que le tournoi porte déjà', () => {
    // Sans ça, ouvrir un vieux P1500 afficherait un sélecteur où rien n'est coché — et le
    // premier enregistrement changerait sa catégorie en silence.
    expect(categoryOptions('P1500')).toContain('P1500');
    expect(categoryOptions('P1500')).toHaveLength(TOURNAMENT_CATEGORY_ORDER.length + 1);
  });

  it('n’invente pas une catégorie inconnue', () => {
    expect(categoryOptions('P42')).toEqual([...TOURNAMENT_CATEGORY_ORDER]);
  });
});

describe('isTournamentCategory', () => {
  it('reconnaît une catégorie en vigueur et rejette le reste', () => {
    expect(isTournamentCategory('P250')).toBe(true);
    expect(isTournamentCategory('P1500')).toBe(false);
    expect(isTournamentCategory('')).toBe(false);
    expect(isTournamentCategory(250)).toBe(false);
  });
});
