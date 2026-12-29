import { readFileSync } from 'fs';
import { join } from 'path';
import { coverageType, COVERAGE_OPTIONS, LIGHTING_BADGE, capacityFor, playerCount, lightingIsInformative, FORMAT_CHOICE_SPORTS, defaultPlayFormat, hasFormatChoice, placesOf } from '@/lib/booking/courtType';

describe('coverageType', () => {
  it('indoor → Intérieur', () => expect(coverageType('indoor').label).toBe('Intérieur'));
  it('semi → Semi-couvert', () => expect(coverageType('semi').label).toBe('Semi-couvert'));
  it('outdoor → Extérieur', () => expect(coverageType('outdoor').label).toBe('Extérieur'));
  it('undefined → Extérieur (fallback rétrocompat)', () => expect(coverageType(undefined).label).toBe('Extérieur'));
  it('chaque cas a une icône et une couleur', () => {
    for (const c of ['indoor', 'outdoor', 'semi'] as const) {
      const t = coverageType(c);
      expect(t.icon).toBeTruthy();
      expect(t.color).toMatch(/^#/);
    }
  });
});
describe('COVERAGE_OPTIONS', () => {
  it("liste les 3 états dans l'ordre Intérieur, Extérieur, Semi-couvert", () => {
    expect(COVERAGE_OPTIONS.map((o) => o.value)).toEqual(['indoor', 'outdoor', 'semi']);
  });
});
describe('LIGHTING_BADGE', () => {
  it('porte le libellé Éclairage', () => expect(LIGHTING_BADGE.label).toBe('Éclairage'));
});
describe('lightingIsInformative', () => {
  it('faux si tous les terrains ont l\'éclairage (badge redondant)', () => {
    expect(lightingIsInformative([{ attributes: { lighting: true } }, { attributes: { lighting: true } }])).toBe(false);
  });
  it("vrai si au moins un terrain n'a pas l'éclairage", () => {
    expect(lightingIsInformative([{ attributes: { lighting: true } }, { attributes: { lighting: false } }])).toBe(true);
  });
  it('lighting absent compte comme non éclairé', () => {
    expect(lightingIsInformative([{ attributes: { lighting: true } }, { attributes: {} }])).toBe(true);
  });
  it('liste vide → faux (rien à distinguer)', () => expect(lightingIsInformative([])).toBe(false));
});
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

// Modèle : __tests__/lib/tournament/scoreFormat.test.ts — le test LIT la source backend, pour qu'une table
// modifiée d'un seul côté fasse tomber la suite au lieu de dériver en silence.
const SOURCE_BACKEND = readFileSync(
  join(__dirname, '..', '..', '..', '..', 'backend', 'src', 'utils', 'courtType.ts'),
  'utf8',
);

describe('courtType — alignement avec le backend', () => {
  it('playerCount : mêmes valeurs des deux côtés', () => {
    expect(playerCount('single')).toBe(2);
    expect(playerCount('double')).toBe(4);
    expect(SOURCE_BACKEND).toContain("format === 'single' ? 2 : 4");
  });

  it.each([
    ['padel', 'double', 4],
    ['padel', 'single', 2],
    ['tennis', 'double', 2],
    ['squash', 'double', 2],
    ['pickleball', 'double', 4],
  ])('capacityFor(%s, %s) = %i', (sport, format, attendu) => {
    expect(capacityFor(sport, format, null)).toBe(attendu);
  });

  it('le backend liste les mêmes sports que le miroir', () => {
    for (const sport of ['tennis', 'squash', 'padel', 'pickleball']) {
      expect(SOURCE_BACKEND).toContain(`case '${sport}':`);
    }
  });

  it('sur une partie ouverte (padel), les deux diviseurs coïncident', () => {
    // C'est ce qui garantit que la part gelée (playerCount) et le montant encaissé par la
    // route d'intent de l'organisateur (capacityFor) parlent du même nombre de places.
    for (const format of ['single', 'double']) {
      expect(playerCount(format)).toBe(capacityFor('padel', format, null));
    }
  });
});

describe('placesOf — nombre de places à la caisse', () => {
  it('capacité du sport, 1 seule place pour un sport loué en entier', () => {
    const { placesOf } = jest.requireActual('../../../lib/booking/courtType') as typeof import('../../../lib/booking/courtType');
    expect(placesOf({ attributes: { format: 'double' }, clubSport: { sport: { key: 'padel' } } }, null)).toBe(4);
    expect(placesOf({ attributes: { format: 'single' }, clubSport: { sport: { key: 'tennis' } } }, null)).toBe(2);
    expect(placesOf({ attributes: {}, clubSport: { sport: { key: 'tennis' } } }, null)).toBe(2);
    expect(placesOf({ attributes: { format: 'double' }, clubSport: { sport: { key: 'golf-sim', soldWhole: true } } }, null)).toBe(1);
  });
});

describe('simple ou double — choisi à la réservation', () => {
  it.each([
    ['tennis', undefined, 'SINGLE', 2], ['tennis', undefined, 'DOUBLE', 4],
    ['badminton', undefined, 'SINGLE', 2], ['badminton', undefined, 'DOUBLE', 4],
    ['pickleball', undefined, 'SINGLE', 2], ['pickleball', undefined, 'DOUBLE', 4],
    ['tennis', 'single', 'DOUBLE', 2],   // un double ne tient pas sur un court simple
    ['padel', undefined, 'SINGLE', 4],   // pas de choix au padel : le choix est ignoré
    ['squash', undefined, 'DOUBLE', 2],
  ])('capacityFor(%s, %s, %s) = %i', (sport, format, choix, attendu) => {
    expect(capacityFor(sport, format, choix)).toBe(attendu);
  });

  it('défaut : simple au tennis et au badminton, double au pickleball, rien ailleurs', () => {
    expect(defaultPlayFormat('tennis')).toBe('SINGLE');
    expect(defaultPlayFormat('badminton')).toBe('SINGLE');
    expect(defaultPlayFormat('pickleball')).toBe('DOUBLE');
    expect(defaultPlayFormat('padel')).toBeNull();
    expect(hasFormatChoice('squash')).toBe(false);
  });

  it('la liste des sports à choix est la même que côté serveur', () => {
    const m = SOURCE_BACKEND.match(/FORMAT_CHOICE_SPORTS = \[([^\]]*)\]/);
    expect(m).not.toBeNull();
    const backend = m![1].split(',').map((x) => x.trim().replace(/'/g, '')).filter(Boolean);
    expect(backend).toEqual([...FORMAT_CHOICE_SPORTS]);
  });

  it('la caisse compte les places du choix : tennis en double = 4 cases', () => {
    const tennis = { attributes: {}, clubSport: { sport: { key: 'tennis' } } };
    expect(placesOf(tennis, 'DOUBLE')).toBe(4);
    expect(placesOf(tennis, null)).toBe(2);
  });
});
