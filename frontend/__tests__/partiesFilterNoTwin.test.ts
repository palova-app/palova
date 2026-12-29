import { readFileSync } from 'fs';
import { join } from 'path';

const src = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

// Le 2026-09-09, `filterNationalMatches` (lib/club/discover.ts) a été supprimée : elle recopiait
// les prédicats de lib/match/partiesFilter.ts (« miroir de la logique de /parties », disait son
// propre commentaire) et avait déjà dérivé — pas de filtre « places libres », pas de tranche
// horaire. Ce test interdit qu'un second juge réapparaisse.
describe('un seul juge des filtres de parties', () => {
  it('lib/club/discover.ts ne rejuge ni le niveau, ni le type, ni le genre, ni les places', () => {
    const s = src('lib/club/discover.ts');
    expect(s).not.toMatch(/rangesOverlap/);
    expect(s).not.toMatch(/competitive/);
    expect(s).not.toMatch(/\bgender\b/);
    expect(s).not.toMatch(/\.full\b/);
    expect(s).not.toMatch(/filterNationalMatches/);
  });

  it('les trois surfaces appellent le juge partagé', () => {
    for (const p of [
      'components/match/OpenMatches.tsx',
      'components/clubhouse/OpenMatchesShowcase.tsx',
      'components/discover/DiscoverMatches.tsx',
    ]) {
      expect(src(p)).toMatch(/from '@\/lib\/match\/partiesFilter'/);
    }
  });

  it('les trois surfaces montent le hook partagé, jamais leur propre état de filtres', () => {
    for (const p of [
      'components/match/OpenMatches.tsx',
      'components/clubhouse/OpenMatchesShowcase.tsx',
      'components/discover/DiscoverMatches.tsx',
    ]) {
      const s = src(p);
      expect(s).toMatch(/usePartiesFilters\(/);
      expect(s).not.toMatch(/savePartiesFilterPref\(/);
    }
  });

  it('chaque surface déclare SA portée', () => {
    expect(src('components/match/OpenMatches.tsx')).toMatch(/scope: 'club'/);
    expect(src('components/clubhouse/OpenMatchesShowcase.tsx')).toMatch(/scope: 'clubhouse'/);
    expect(src('components/discover/DiscoverMatches.tsx')).toMatch(/scope: 'discover'/);
  });
});
