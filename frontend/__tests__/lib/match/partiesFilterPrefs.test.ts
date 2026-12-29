import {
  loadPartiesFilterPref, savePartiesFilterPref, PartiesFilterPref,
  loadPartiesFiltersOpenPref, savePartiesFiltersOpenPref,
  loadPartiesAlertsOpenPref, savePartiesAlertsOpenPref,
} from '@/lib/match/partiesFilterPrefs';

describe('partiesFilterPrefs', () => {
  beforeEach(() => window.localStorage.clear());

  it('rien de mémorisé → null', () => {
    expect(loadPartiesFilterPref()).toBeNull();
  });

  it('round-trip save/load', () => {
    const pref: PartiesFilterPref = {
      fMin: 3, fMax: 6, kindFilter: 'competitive', genderFilter: 'MIXED', availability: 'free', sport: 'all',
      timeOfDay: 'evening', hourFrom: null, hourTo: null,
    };
    savePartiesFilterPref(pref);
    expect(loadPartiesFilterPref()).toEqual(pref);
  });

  // ⚠️ `sport` est arrivé après les 5 autres filtres (2026-08-23) : exactement le précédent
  // d'`availability`. Une préférence déjà stockée ne le porte pas et doit rester VALIDE,
  // sinon tous les joueurs qui avaient réglé leurs filtres les perdent au premier chargement.
  it('préférence stockée sans `sport` : valide, repli « all »', () => {
    window.localStorage.setItem('palova:parties-filters', JSON.stringify({
      fMin: 3, fMax: 6, kindFilter: 'all', genderFilter: 'all', availability: 'free',
    }));
    expect(loadPartiesFilterPref()).toEqual({
      fMin: 3, fMax: 6, kindFilter: 'all', genderFilter: 'all', availability: 'free', sport: 'all',
      timeOfDay: 'all', hourFrom: null, hourTo: null,
    });
  });

  it('round-trip avec un sport', () => {
    const pref: PartiesFilterPref = {
      fMin: 1, fMax: 8, kindFilter: 'all', genderFilter: 'all', availability: 'all', sport: 'tennis',
      timeOfDay: 'all', hourFrom: null, hourTo: null,
    };
    savePartiesFilterPref(pref);
    expect(loadPartiesFilterPref()).toEqual(pref);
  });

  it('round-trip avec une plage d’heures custom', () => {
    const pref: PartiesFilterPref = {
      fMin: 1, fMax: 8, kindFilter: 'all', genderFilter: 'all', availability: 'all', sport: 'all',
      timeOfDay: 'all', hourFrom: '18:00', hourTo: '21:00',
    };
    savePartiesFilterPref(pref);
    expect(loadPartiesFilterPref()).toEqual(pref);
  });

  // Même précédent qu’`availability`/`sport` : `timeOfDay`/`hourFrom`/`hourTo` arrivent après
  // coup (2026-09-01). Une préférence déjà stockée ne les porte pas et doit rester VALIDE,
  // sinon tous les joueurs qui avaient réglé leurs filtres les perdent au premier chargement.
  it('préférence stockée sans timeOfDay/hourFrom/hourTo : valide, repli « all »/null', () => {
    window.localStorage.setItem('palova:parties-filters', JSON.stringify({
      fMin: 3, fMax: 6, kindFilter: 'all', genderFilter: 'all', availability: 'free', sport: 'tennis',
    }));
    expect(loadPartiesFilterPref()).toEqual({
      fMin: 3, fMax: 6, kindFilter: 'all', genderFilter: 'all', availability: 'free', sport: 'tennis',
      timeOfDay: 'all', hourFrom: null, hourTo: null,
    });
  });

  it('timeOfDay hors énumération → null', () => {
    window.localStorage.setItem('palova:parties-filters', JSON.stringify({
      fMin: 1, fMax: 8, kindFilter: 'all', genderFilter: 'all', timeOfDay: 'nawak',
    }));
    expect(loadPartiesFilterPref()).toBeNull();
  });

  it('hourFrom non-chaîne (et non null) → null', () => {
    window.localStorage.setItem('palova:parties-filters', JSON.stringify({
      fMin: 1, fMax: 8, kindFilter: 'all', genderFilter: 'all', hourFrom: 42,
    }));
    expect(loadPartiesFilterPref()).toBeNull();
  });

  it('`sport` non-chaîne → préférence rejetée', () => {
    window.localStorage.setItem('palova:parties-filters', JSON.stringify({
      fMin: 1, fMax: 8, kindFilter: 'all', genderFilter: 'all', availability: 'all', sport: 42,
    }));
    expect(loadPartiesFilterPref()).toBeNull();
  });

  it('JSON corrompu → null (pas d\'exception)', () => {
    window.localStorage.setItem('palova:parties-filters', '{not json');
    expect(loadPartiesFilterPref()).toBeNull();
  });

  it('fMin > fMax → null', () => {
    window.localStorage.setItem('palova:parties-filters', JSON.stringify({ fMin: 6, fMax: 3, kindFilter: 'all', genderFilter: 'all' }));
    expect(loadPartiesFilterPref()).toBeNull();
  });

  it('kindFilter hors énumération → null', () => {
    window.localStorage.setItem('palova:parties-filters', JSON.stringify({ fMin: 1, fMax: 8, kindFilter: 'nawak', genderFilter: 'all' }));
    expect(loadPartiesFilterPref()).toBeNull();
  });

  it('champ manquant → null', () => {
    window.localStorage.setItem('palova:parties-filters', JSON.stringify({ fMin: 1, fMax: 8 }));
    expect(loadPartiesFilterPref()).toBeNull();
  });

  // `availability` est arrivée après les 3 autres filtres : une préférence déjà stockée par
  // un joueur ne la porte pas et doit rester VALIDE, sinon tous les joueurs perdent leurs
  // filtres au premier chargement.
  it('préférence antérieure sans availability → valide, repli sur « all »', () => {
    window.localStorage.setItem('palova:parties-filters', JSON.stringify({ fMin: 2, fMax: 5, kindFilter: 'friendly', genderFilter: 'WOMEN' }));
    // (`sport` puis `timeOfDay`/`hourFrom`/`hourTo` sont les champs arrivés après coup — même repli.)
    expect(loadPartiesFilterPref()).toEqual({
      fMin: 2, fMax: 5, kindFilter: 'friendly', genderFilter: 'WOMEN', availability: 'all', sport: 'all',
      timeOfDay: 'all', hourFrom: null, hourTo: null,
    });
  });

  it('availability hors énumération → null', () => {
    window.localStorage.setItem('palova:parties-filters', JSON.stringify({ fMin: 1, fMax: 8, kindFilter: 'all', genderFilter: 'all', availability: 'nawak' }));
    expect(loadPartiesFilterPref()).toBeNull();
  });

  it('« offPeak » est une valeur mémorisable comme les autres', () => {
    window.localStorage.setItem('palova:parties-filters', JSON.stringify({
      fMin: 1, fMax: 8, kindFilter: 'all', genderFilter: 'all', availability: 'all', sport: 'all',
      timeOfDay: 'offPeak', hourFrom: null, hourTo: null,
    }));
    expect(loadPartiesFilterPref()?.timeOfDay).toBe('offPeak');
  });

  it('« peak » aussi', () => {
    window.localStorage.setItem('palova:parties-filters', JSON.stringify({
      fMin: 1, fMax: 8, kindFilter: 'all', genderFilter: 'all', availability: 'all', sport: 'all',
      timeOfDay: 'peak', hourFrom: null, hourTo: null,
    }));
    expect(loadPartiesFilterPref()?.timeOfDay).toBe('peak');
  });
});

describe('partiesFiltersOpenPref (tiroir /parties)', () => {
  beforeEach(() => window.localStorage.clear());

  it('rien de mémorisé → ouvert (true)', () => {
    expect(loadPartiesFiltersOpenPref('club', true)).toBe(true);
  });

  it('round-trip : fermé', () => {
    savePartiesFiltersOpenPref('club', false);
    expect(loadPartiesFiltersOpenPref('club', true)).toBe(false);
  });

  it('round-trip : ouvert', () => {
    savePartiesFiltersOpenPref('club', false);
    savePartiesFiltersOpenPref('club', true);
    expect(loadPartiesFiltersOpenPref('club', true)).toBe(true);
  });

  it('indépendant de PartiesFilterPref : sauver les filtres ne touche pas au tiroir', () => {
    savePartiesFiltersOpenPref('club', false);
    savePartiesFilterPref({ fMin: 2, fMax: 5, kindFilter: 'friendly', genderFilter: 'WOMEN', availability: 'free', sport: 'all', timeOfDay: 'all', hourFrom: null, hourTo: null });
    expect(loadPartiesFiltersOpenPref('club', true)).toBe(false);
  });
});

describe('partiesAlertsOpenPref (panneau d\'alertes /parties)', () => {
  beforeEach(() => window.localStorage.clear());

  it('rien de mémorisé → replié (false) — divergence assumée avec le tiroir de filtres', () => {
    expect(loadPartiesAlertsOpenPref()).toBe(false);
  });

  it('round-trip : ouvert puis refermé', () => {
    savePartiesAlertsOpenPref(true);
    expect(loadPartiesAlertsOpenPref()).toBe(true);
    savePartiesAlertsOpenPref(false);
    expect(loadPartiesAlertsOpenPref()).toBe(false);
  });

  it('indépendant du tiroir de filtres', () => {
    savePartiesFiltersOpenPref('club', true);
    savePartiesAlertsOpenPref(false);
    expect(loadPartiesFiltersOpenPref('club', true)).toBe(true);
    expect(loadPartiesAlertsOpenPref()).toBe(false);
  });
});

describe('trois portées indépendantes', () => {
  beforeEach(() => window.localStorage.clear());

  const pref = {
    fMin: 3, fMax: 5, kindFilter: 'all' as const, genderFilter: 'all' as const,
    availability: 'all' as const, sport: 'all', timeOfDay: 'all' as const,
    hourFrom: null, hourTo: null,
  };

  it('écrire dans une portée ne touche pas les autres', () => {
    savePartiesFilterPref(pref, 'clubhouse');
    expect(loadPartiesFilterPref('clubhouse')).toEqual(pref);
    expect(loadPartiesFilterPref('club')).toBeNull();
    expect(loadPartiesFilterPref('discover')).toBeNull();
  });

  it('sans portée : la portée /parties, inchangée', () => {
    savePartiesFilterPref(pref);
    expect(localStorage.getItem('palova:parties-filters')).not.toBeNull();
  });

  it('l’ancien format de la clé discover est rejeté, retour aux défauts', () => {
    localStorage.setItem('palova:discover-parties-filters', JSON.stringify(
      { quand: 'today', from: null, to: null, type: 'all', genre: 'all', fMin: 2, fMax: 7, sport: 'padel' },
    ));
    expect(loadPartiesFilterPref('discover')).toBeNull();
  });

  it('le tiroir se mémorise par portée, avec son propre défaut', () => {
    expect(loadPartiesFiltersOpenPref('clubhouse', false)).toBe(false);
    savePartiesFiltersOpenPref('clubhouse', true);
    expect(loadPartiesFiltersOpenPref('clubhouse', false)).toBe(true);
    expect(loadPartiesFiltersOpenPref('discover', false)).toBe(false);
  });
});
