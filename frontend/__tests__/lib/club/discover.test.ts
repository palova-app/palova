import {
  parseLocationQuery, sortMatchesByDistance, distanceLabel, filterMatchesByLocation,
  clubsStateToStored, storedToClubsFilters,
} from '@/lib/club/discover';
import type { NationalOpenMatch, NationalOpenMatchClub } from '@/lib/api';

function makeClub(over: Partial<NationalOpenMatchClub> = {}): NationalOpenMatchClub {
  return {
    slug: 'padel-arena-paris',
    name: 'Padel Arena Paris',
    city: 'Paris',
    timezone: 'Europe/Paris',
    accentColor: '#5e93da',
    logoUrl: null,
    latitude: 48.8566,
    longitude: 2.3522,
    department: null,
    departmentCode: null,
    ...over,
  };
}

function makeMatch(over: Partial<NationalOpenMatch> = {}): NationalOpenMatch {
  return {
    id: 'm1',
    resourceName: 'Court 1',
    sport: { key: 'padel', name: 'Padel' },
    startTime: '2026-07-08T16:00:00.000Z',
    endTime: '2026-07-08T17:30:00.000Z',
    maxPlayers: 4,
    pricePerPlayer: '6.25',
    spotsLeft: 2,
    full: false,
    targetLevelMin: 4,
    targetLevelMax: 6,
    players: [],
    club: makeClub(),
    ...over,
  };
}

// Filtre niveau/type/genre/sport/quand : parti dans lib/match/partiesFilter.ts le 2026-09-09
// (calcul jumeau supprimé) — couvert par __tests__/lib/match/partiesFilter.test.ts et
// __tests__/lib/match/partiesWhen.test.ts, pas ici. Seule dimension propre à ce module : la
// localisation (filterMatchesByLocation, ci-dessous).
describe('filterMatchesByLocation', () => {
  const at = (city: string, dept: string | null, department: string | null = null) => ({
    club: { city, departmentCode: dept, department },
  } as unknown as NationalOpenMatch);

  it('sans critère, tout passe', () => {
    const xs = [at('Paris', '75'), at('Lyon', '69')];
    expect(filterMatchesByLocation(xs, { city: null, deptCodes: [] })).toHaveLength(2);
  });

  it('le département prime sur la ville', () => {
    const xs = [at('Paris', '75'), at('Lyon', '69')];
    expect(filterMatchesByLocation(xs, { city: 'Lyon', deptCodes: ['75'] })).toHaveLength(1);
    expect(filterMatchesByLocation(xs, { city: 'Lyon', deptCodes: ['75'] })[0].club.city).toBe('Paris');
  });

  it('la ville se compare sans casse ni accents', () => {
    expect(filterMatchesByLocation([at('Nîmes', '30')], { city: 'nimes', deptCodes: [] })).toHaveLength(1);
  });

  it('departmentCode null : exclu quand un filtre de département est actif', () => {
    // ⚠️ Le garde `!= null` protège aussi `.toUpperCase()` d'un crash sur null, pas
    // seulement l'inclusion : sans lui, ce club plante le filtre au lieu d'en sortir.
    const xs = [at('Paris', null), at('Lyon', '69')];
    const filtered = filterMatchesByLocation(xs, { city: null, deptCodes: ['69'] });
    expect(filtered).toHaveLength(1);
    expect(filtered[0].club.city).toBe('Lyon');
  });

  it('la recherche par ville trouve aussi une correspondance sur le département', () => {
    const muret = at('Muret', '31', 'Haute-Garonne');
    expect(filterMatchesByLocation([muret], { city: 'haute-garonne', deptCodes: [] })).toHaveLength(1);
  });
});

describe('sortMatchesByDistance', () => {
  it('coords null → ordre conservé, distanceKm null partout', () => {
    const a = makeMatch({ id: 'a' });
    const b = makeMatch({ id: 'b' });
    const ranked = sortMatchesByDistance([a, b], null);
    expect(ranked.map((r) => r.match.id)).toEqual(['a', 'b']);
    expect(ranked.every((r) => r.distanceKm === null)).toBe(true);
  });

  it('avec des coords Paris : Lyon après Paris, club sans lat/lng en dernier, Paris ≈ 0', () => {
    const paris = makeMatch({ id: 'paris', club: makeClub({ latitude: 48.8566, longitude: 2.3522 }) });
    const lyon = makeMatch({ id: 'lyon', club: makeClub({ latitude: 45.764, longitude: 4.8357 }) });
    const noCoords = makeMatch({ id: 'nocoords', club: makeClub({ latitude: null, longitude: null }) });
    const parisCoords = { lat: 48.8566, lng: 2.3522 };

    const ranked = sortMatchesByDistance([lyon, noCoords, paris], parisCoords);

    expect(ranked.map((r) => r.match.id)).toEqual(['paris', 'lyon', 'nocoords']);
    expect(ranked[0].distanceKm).not.toBeNull();
    expect(ranked[0].distanceKm!).toBeCloseTo(0, 1);
    expect(ranked[2].distanceKm).toBeNull();
  });

  it('favoris en tête même avec des coordonnées actives (favori prime sur la distance)', () => {
    const near = makeMatch({ id: 'near', club: makeClub({ slug: 'near-club', latitude: 48.86, longitude: 2.35 }) });
    const farFavorite = makeMatch({ id: 'far-fav', club: makeClub({ slug: 'far-club', latitude: 45.76, longitude: 4.83 }) });
    const parisCoords = { lat: 48.8566, lng: 2.3522 };

    const ranked = sortMatchesByDistance([near, farFavorite], parisCoords, new Set(['far-club']));

    expect(ranked.map((r) => r.match.id)).toEqual(['far-fav', 'near']);
  });

  it("distance respectée à l'intérieur de chaque groupe (favoris, puis le reste)", () => {
    const favNear = makeMatch({ id: 'fav-near', club: makeClub({ slug: 'fav-near', latitude: 48.86, longitude: 2.35 }) });
    const favFar = makeMatch({ id: 'fav-far', club: makeClub({ slug: 'fav-far', latitude: 45.76, longitude: 4.83 }) });
    const restNear = makeMatch({ id: 'rest-near', club: makeClub({ slug: 'rest-near', latitude: 48.87, longitude: 2.36 }) });
    const parisCoords = { lat: 48.8566, lng: 2.3522 };

    const ranked = sortMatchesByDistance([favFar, restNear, favNear], parisCoords, new Set(['fav-near', 'fav-far']));

    expect(ranked.map((r) => r.match.id)).toEqual(['fav-near', 'fav-far', 'rest-near']);
  });

  it("sans favori, tri identique à l'appel à 2 arguments (défaut rétrocompatible)", () => {
    const a = makeMatch({ id: 'a', club: makeClub({ slug: 'a-club', latitude: 48.86, longitude: 2.35 }) });
    const b = makeMatch({ id: 'b', club: makeClub({ slug: 'b-club', latitude: 45.76, longitude: 4.83 }) });
    const parisCoords = { lat: 48.8566, lng: 2.3522 };

    expect(sortMatchesByDistance([b, a], parisCoords)).toEqual(sortMatchesByDistance([b, a], parisCoords, new Set()));
  });
});

describe('distanceLabel', () => {
  it('0.85 km → « 850 m »', () => {
    expect(distanceLabel(0.85)).toBe('850 m');
  });

  it('3.4 km → « 3 km »', () => {
    expect(distanceLabel(3.4)).toBe('3 km');
  });

  it('12.6 km → « 13 km »', () => {
    expect(distanceLabel(12.6)).toBe('13 km');
  });
});

describe('parseLocationQuery — ville, code postal ou département', () => {
  it('vide → aucun filtre', () => {
    expect(parseLocationQuery('')).toEqual({ city: null, deptCodes: [] });
    expect(parseLocationQuery('   ')).toEqual({ city: null, deptCodes: [] });
  });
  it('code postal 5 chiffres → département (2 premiers chiffres)', () => {
    expect(parseLocationQuery('31770')).toEqual({ city: null, deptCodes: ['31'] });
  });
  it('code postal DOM 97x → département 3 chiffres', () => {
    expect(parseLocationQuery('97400')).toEqual({ city: null, deptCodes: ['974'] });
  });
  it('code postal corse 20xxx → 2A et 2B', () => {
    expect(parseLocationQuery('20090')).toEqual({ city: null, deptCodes: ['2A', '2B'] });
  });
  it('code département direct (2 ou 3 chiffres)', () => {
    expect(parseLocationQuery('31')).toEqual({ city: null, deptCodes: ['31'] });
    expect(parseLocationQuery('974')).toEqual({ city: null, deptCodes: ['974'] });
  });
  it('20 seul → 2A et 2B ; 2a/2b → code corse majuscule', () => {
    expect(parseLocationQuery('20')).toEqual({ city: null, deptCodes: ['2A', '2B'] });
    expect(parseLocationQuery('2a')).toEqual({ city: null, deptCodes: ['2A'] });
    expect(parseLocationQuery('2B')).toEqual({ city: null, deptCodes: ['2B'] });
  });
  it('texte → recherche par nom (ville ou département)', () => {
    expect(parseLocationQuery('Colomiers')).toEqual({ city: 'Colomiers', deptCodes: [] });
  });
});

describe('clubsStateToStored / storedToClubsFilters', () => {
  it('aller-retour préserve q et sport', () => {
    const stored = clubsStateToStored({ q: 'Padel', sport: 'padel' });
    expect(stored).toEqual({ q: 'Padel', sport: 'padel' });
    expect(storedToClubsFilters(stored)).toEqual(stored);
  });

  it('entrée corrompue → état par défaut tolérant', () => {
    expect(storedToClubsFilters(null)).toEqual({ q: '', sport: '' });
    expect(storedToClubsFilters({ q: 42, sport: null })).toEqual({ q: '', sport: '' });
  });
});
