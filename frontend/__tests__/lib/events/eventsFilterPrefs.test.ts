import {
  loadEventsFilterPref, saveEventsFilterPref, EventsFilterPref,
  loadEventsFiltersOpenPref, saveEventsFiltersOpenPref,
} from '@/lib/events/eventsFilterPrefs';

describe('eventsFilterPrefs', () => {
  beforeEach(() => window.localStorage.clear());

  it('rien de mémorisé → null', () => {
    expect(loadEventsFilterPref()).toBeNull();
  });

  it('round-trip save/load', () => {
    const pref: EventsFilterPref = {
      source: 'competitions', categories: ['P100', 'P500'], genders: ['MEN'], kinds: [], memberOnly: true,
    };
    saveEventsFilterPref(pref);
    expect(loadEventsFilterPref()).toEqual(pref);
  });

  it('JSON corrompu → null (pas d’exception)', () => {
    window.localStorage.setItem('palova:events-filters', '{not json');
    expect(loadEventsFilterPref()).toBeNull();
  });

  it('valeur de source inconnue → null', () => {
    window.localStorage.setItem('palova:events-filters', JSON.stringify({
      source: 'nimportequoi', categories: [], genders: [], kinds: [], memberOnly: false,
    }));
    expect(loadEventsFilterPref()).toBeNull();
  });

  it('valeur de genre inconnue dans le tableau → null', () => {
    window.localStorage.setItem('palova:events-filters', JSON.stringify({
      source: 'tout', categories: [], genders: ['ROBOT'], kinds: [], memberOnly: false,
    }));
    expect(loadEventsFilterPref()).toBeNull();
  });

  it('champ manquant → null', () => {
    window.localStorage.setItem('palova:events-filters', JSON.stringify({ source: 'tout' }));
    expect(loadEventsFilterPref()).toBeNull();
  });
});

describe('eventsFilterPrefs — état du tiroir', () => {
  beforeEach(() => window.localStorage.clear());

  it('rien de mémorisé → ouvert', () => {
    expect(loadEventsFiltersOpenPref()).toBe(true);
  });

  it('round-trip fermé puis rouvert', () => {
    saveEventsFiltersOpenPref(false);
    expect(loadEventsFiltersOpenPref()).toBe(false);
    saveEventsFiltersOpenPref(true);
    expect(loadEventsFiltersOpenPref()).toBe(true);
  });

  it('clé dédiée : régler le tiroir n’écrase pas les filtres mémorisés', () => {
    const pref: EventsFilterPref = {
      source: 'competitions', categories: ['P100'], genders: [], kinds: [], memberOnly: false,
    };
    saveEventsFilterPref(pref);
    saveEventsFiltersOpenPref(false);
    expect(loadEventsFilterPref()).toEqual(pref);
  });

  // Seule l'ABSENCE de clé vaut « ouvert » (le défaut) ; toute valeur stockée autre que « 1 »
  // est lue comme fermée — même règle que /parties (lib/match/partiesFilterPrefs.ts).
  it('valeur inattendue en stock → fermé', () => {
    window.localStorage.setItem('palova:events-filters-open', 'peut-être');
    expect(loadEventsFiltersOpenPref()).toBe(false);
  });
});
