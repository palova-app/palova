import { capacityFor, playerCount, capacityOf } from '../courtType';

describe('capacityFor', () => {
  it('padel → 4', () => expect(capacityFor('padel', undefined, null)).toBe(4));
  it('padel single → 2', () => expect(capacityFor('padel', 'single', null)).toBe(2));
  it('tennis → 2', () => expect(capacityFor('tennis', undefined, null)).toBe(2));
  it('squash → 2', () => expect(capacityFor('squash', undefined, null)).toBe(2));
  it('pickleball → 4', () => expect(capacityFor('pickleball', undefined, null)).toBe(4));
  it('pickleball single → 2', () => expect(capacityFor('pickleball', 'single', null)).toBe(2));
  it('sport inconnu → 4', () => expect(capacityFor('badminton', undefined, null)).toBe(4));
  it('sport inconnu single → 2', () => expect(capacityFor('badminton', 'single', null)).toBe(2));
  it('sport undefined (sans format) → 4', () => expect(capacityFor(undefined, undefined, null)).toBe(4));
});

// ⚠️ Garde du basculement de `playerCount` vers `capacityFor`/`capacityOf` sur les chemins
// multi-sports (2026-08-22, ouverture des parties ouvertes au tennis). Les deux fonctions
// doivent rendre le MÊME nombre partout où le padel passe : si elles divergeaient un jour,
// le changement cesserait d'être un no-op pour les parties de padel déjà en base.
describe('capacityFor / playerCount — accord sur le padel', () => {
  it.each([undefined, 'double', 'single', 'inconnu'])('padel, format %s : mêmes places', (format) => {
    expect(capacityFor('padel', format, null)).toBe(playerCount(format));
  });

  it('le tennis est justement là où elles DIVERGENT (2 contre 4)', () => {
    expect(capacityFor('tennis', undefined, null)).toBe(2);
    expect(playerCount(undefined)).toBe(4);
  });

  it('capacityOf lit le format dans les attributs du terrain', () => {
    expect(capacityOf('tennis', { format: 'single' }, null)).toBe(2);
    expect(capacityOf('tennis', null, null)).toBe(2);
    expect(capacityOf('padel', null, null)).toBe(4);
    expect(capacityOf('padel', { format: 'single' }, null)).toBe(2);
    expect(capacityOf(undefined, undefined, null)).toBe(4);
  });

  // ⚠️ Au tennis, le SPORT gagne sur un `double` déclaré : décision déjà fixée par
  // `clubs.stripe-intent.routes.test.ts` (« tennis (capacité 2) », sur un court `double`).
  // Le tennis en double reste donc inatteignable — écart connu, pas un oubli de `capacityOf`.
  it('tennis déclaré « double » reste à 2 places', () => {
    expect(capacityOf('tennis', { format: 'double' }, null)).toBe(2);
  });
});

describe('simple ou double (décision du 2026-09-28)', () => {
  const { capacityFor: cap, capacityOf: capOf, defaultPlayFormat, FORMAT_CHOICE_SPORTS } =
    jest.requireActual('../courtType') as typeof import('../courtType');

  it('null = la règle d’aujourd’hui, pour chaque sport', () => {
    expect(cap('tennis', 'double', null)).toBe(2);
    expect(cap('squash', 'double', null)).toBe(2);
    expect(cap('padel', 'double', null)).toBe(4);
    expect(cap('pickleball', 'double', null)).toBe(4);
    expect(cap('badminton', 'double', null)).toBe(4);
  });
  it('le choix du joueur fait la capacité des sports à choix', () => {
    expect(cap('tennis', 'double', 'DOUBLE')).toBe(4);
    expect(cap('tennis', 'double', 'SINGLE')).toBe(2);
    expect(cap('badminton', 'double', 'SINGLE')).toBe(2);
    expect(cap('pickleball', 'double', 'DOUBLE')).toBe(4);
  });
  it('un court « single » reste à 2, quel que soit le choix', () => {
    expect(cap('tennis', 'single', 'DOUBLE')).toBe(2);
  });
  it('le choix est ignoré hors des sports à choix', () => {
    expect(cap('padel', 'double', 'SINGLE')).toBe(4);
    expect(cap('squash', 'double', 'DOUBLE')).toBe(2);
  });
  it('défauts : simple au tennis et au badminton, double au pickleball, rien ailleurs', () => {
    expect([...FORMAT_CHOICE_SPORTS]).toEqual(['tennis', 'badminton', 'pickleball']);
    expect(defaultPlayFormat('tennis')).toBe('SINGLE');
    expect(defaultPlayFormat('badminton')).toBe('SINGLE');
    expect(defaultPlayFormat('pickleball')).toBe('DOUBLE');
    expect(defaultPlayFormat('padel')).toBeNull();
  });
  it('capacityOf lit le format du court dans les attributs', () => {
    expect(capOf('tennis', { format: 'double' }, 'DOUBLE')).toBe(4);
  });
});
