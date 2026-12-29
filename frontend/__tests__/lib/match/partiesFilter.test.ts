import {
  activePartiesFilters,
  anyPartiesFilterActive,
  filterMatches,
  matchPassesFilters,
  partiesFilterSummary,
  prefToFilterState,
  type FilterableMatch,
  type PartiesFilterContext,
  type PartiesFilterState,
} from '@/lib/match/partiesFilter';
import { WHEN_DEFAULT } from '@/lib/match/partiesWhen';
import type { PartiesFilterPref } from '@/lib/match/partiesFilterPrefs';

const PADEL = { key: 'padel', name: 'Padel' };
const TENNIS = { key: 'tennis', name: 'Tennis' };

const STATE: PartiesFilterState = {
  fMin: 1, fMax: 8, kindFilter: 'all', genderFilter: 'all', availability: 'all',
  sport: 'all', when: WHEN_DEFAULT,
};

// Club de référence : classement actif, deux sports à parties ouvertes, aucune heure creuse
// réglée.
const CTX: PartiesFilterContext = {
  levelEnabled: true, authenticated: true, sportOptions: [PADEL, TENNIS], timezone: 'Europe/Paris',
  // 2026-09-05T18:00:00Z = le 5 à 20 h à Paris, le 5 à 14 h à New York.
  offPeakHours: null, nowMs: Date.parse('2026-09-05T18:00:00Z'),
};

// 18:00 UTC = 20:00 à Paris (heure d'été) → soirée du 5 septembre.
const match = (over: Partial<FilterableMatch> = {}): FilterableMatch => ({
  startTime: '2026-09-05T18:00:00Z', endTime: '2026-09-05T19:30:00Z',
  targetLevelMin: 4, targetLevelMax: 6, competitive: true, gender: null, full: false,
  sport: PADEL, ...over,
});

const pass = (s: Partial<PartiesFilterState>, m: Partial<FilterableMatch> = {}, c: Partial<PartiesFilterContext> = {}) =>
  matchPassesFilters(match(m), { ...STATE, ...s }, { ...CTX, ...c });

describe('partiesFilter — les prédicats', () => {
  it('niveau : retient une partie dont la fourchette CHEVAUCHE la mienne', () => {
    expect(pass({ fMin: 6, fMax: 8 })).toBe(true);   // 4–6 touche 6
    expect(pass({ fMin: 1, fMax: 3 })).toBe(false);  // 4–6 entièrement au-dessus
  });

  it('niveau : une partie « ouverte à tous » passe toujours', () => {
    expect(pass({ fMin: 7, fMax: 8 }, { targetLevelMin: null, targetLevelMax: null })).toBe(true);
  });

  it('niveau : un visiteur DÉCONNECTÉ n’a pas de puce Niveau à l’écran, donc aucune '
    + 'fourchette (même mémorisée) ne doit écarter quoi que ce soit', () => {
    // La partie est hors [7,8] : filtrée pour un connecté, jamais pour un anonyme.
    expect(pass({ fMin: 7, fMax: 8 }, {}, { authenticated: true })).toBe(false);
    expect(pass({ fMin: 7, fMax: 8 }, {}, { authenticated: false })).toBe(true);
  });

  it('type de partie : Amicale ne garde que les non classées', () => {
    expect(pass({ kindFilter: 'friendly' }, { competitive: false })).toBe(true);
    expect(pass({ kindFilter: 'friendly' }, { competitive: true })).toBe(false);
    expect(pass({ kindFilter: 'competitive' }, { competitive: true })).toBe(true);
  });

  it('genre : Féminine écarte une partie ouverte à tous', () => {
    expect(pass({ genderFilter: 'WOMEN' }, { gender: 'WOMEN' })).toBe(true);
    expect(pass({ genderFilter: 'WOMEN' }, { gender: null })).toBe(false);
  });

  it('disponibilité : « places libres » écarte une partie complète', () => {
    expect(pass({ availability: 'free' }, { full: true })).toBe(false);
    expect(pass({ availability: 'free' }, { full: false })).toBe(true);
  });

  it('sport : ne garde que le sport demandé', () => {
    expect(pass({ sport: 'tennis' }, { sport: TENNIS })).toBe(true);
    expect(pass({ sport: 'tennis' }, { sport: PADEL })).toBe(false);
  });

  it('heure : une partie du soir ne passe pas le filtre « Matin »', () => {
    expect(pass({ when: { ...WHEN_DEFAULT, timeOfDay: 'morning' } })).toBe(false);
    expect(pass({ when: { ...WHEN_DEFAULT, timeOfDay: 'evening' } })).toBe(true);
  });

  it('fuseau : « aujourd’hui » se juge dans le fuseau du club de CHAQUE partie', () => {
    const when = { ...WHEN_DEFAULT, dayPreset: 'today' as const };
    // 23:30Z = le 6 à 01 h 30 à Paris (demain), mais encore le 5 à 19 h 30 à New York.
    const m = { startTime: '2026-09-05T23:30:00Z', endTime: '2026-09-06T01:00:00Z' };
    expect(pass({ when }, { ...m, club: { timezone: 'America/New_York' } })).toBe(true);
    expect(pass({ when }, { ...m, club: { timezone: 'Europe/Paris' } })).toBe(false);
  });

  it('fuseau : une partie qui n’en déclare pas retombe sur celui du contexte', () => {
    const when = { ...WHEN_DEFAULT, dayPreset: 'today' as const };
    expect(pass({ when }, { startTime: '2026-09-05T23:30:00Z', endTime: '2026-09-06T01:00:00Z' })).toBe(false);
    expect(pass({ when }, {})).toBe(true); // 18:00Z = 20 h à Paris, le 5
  });
});

// Le cœur du module : un critère qu'aucun contrôle ne permet de défaire ne doit RIEN écarter,
// sinon la liste se vide en silence (cf. la spec, tableau des six gardes).
describe('partiesFilter — les gardes', () => {
  it('classement coupé : la fourchette mémorisée n’écarte plus rien', () => {
    expect(pass({ fMin: 1, fMax: 3 })).toBe(false);
    expect(pass({ fMin: 1, fMax: 3 }, {}, { levelEnabled: false })).toBe(true);
  });

  it('classement coupé : Classée/Amicale n’écarte plus rien', () => {
    expect(pass({ kindFilter: 'friendly' })).toBe(false);
    expect(pass({ kindFilter: 'friendly' }, {}, { levelEnabled: false })).toBe(true);
  });

  it('sport absent de l’offre du club : le critère est inerte', () => {
    expect(pass({ sport: 'squash' }, { sport: PADEL })).toBe(true);
  });

  it('moins de 2 sports offerts : le critère est inerte', () => {
    expect(pass({ sport: 'tennis' }, { sport: PADEL }, { sportOptions: [PADEL] })).toBe(true);
  });

  it('club sans heures creuses : « Creuses » retombe sur toute la journée', () => {
    expect(pass({ when: { ...WHEN_DEFAULT, timeOfDay: 'offPeak' } })).toBe(true);
  });

  it('déconnecté : la fourchette mémorisée n’écarte plus rien (la puce Niveau n’existe pas '
    + 'pour un anonyme — MatchesFilterBar.showLevel)', () => {
    expect(pass({ fMin: 1, fMax: 3 })).toBe(false);
    expect(pass({ fMin: 1, fMax: 3 }, {}, { authenticated: false })).toBe(true);
  });

  it('nowMs null : aucun filtre de jour ni d’heure', () => {
    const when = { ...WHEN_DEFAULT, dayPreset: 'today' as const, timeOfDay: 'morning' as const };
    expect(pass({ when }, {}, { nowMs: null })).toBe(true);
  });

  it('le genre et la disponibilité survivent à un classement coupé', () => {
    // Ils ne dépendent pas du classement : les neutraliser avec lui serait une garde de trop.
    expect(pass({ genderFilter: 'WOMEN' }, { gender: null }, { levelEnabled: false })).toBe(false);
    expect(pass({ availability: 'free' }, { full: true }, { levelEnabled: false })).toBe(false);
  });
});

describe('activePartiesFilters / anyPartiesFilterActive', () => {
  it('rien de réglé → aucun filtre actif', () => {
    expect(anyPartiesFilterActive(STATE, CTX)).toBe(false);
  });

  it('une fourchette réglée → actif, et inactif si le club a coupé le classement', () => {
    const s = { ...STATE, fMin: 3, fMax: 5 };
    expect(activePartiesFilters(s, CTX).level).toBe(true);
    expect(activePartiesFilters(s, { ...CTX, levelEnabled: false }).level).toBe(false);
    expect(anyPartiesFilterActive(s, { ...CTX, levelEnabled: false })).toBe(false);
  });

  it('une fourchette réglée → inactif si déconnecté (même garde que MatchesFilterBar.showLevel, '
    + 'qui masque la puce à un anonyme)', () => {
    const s = { ...STATE, fMin: 3, fMax: 5 };
    expect(activePartiesFilters(s, { ...CTX, authenticated: false }).level).toBe(false);
    expect(anyPartiesFilterActive(s, { ...CTX, authenticated: false })).toBe(false);
  });

  it('l’heure compte, le jour aussi', () => {
    expect(anyPartiesFilterActive({ ...STATE, when: { ...WHEN_DEFAULT, timeOfDay: 'evening' } }, CTX)).toBe(true);
    expect(anyPartiesFilterActive({ ...STATE, when: { ...WHEN_DEFAULT, dayPreset: 'today' } }, CTX)).toBe(true);
  });
});

describe('filterMatches', () => {
  it('ne garde que les parties conformes, dans l’ordre reçu', () => {
    const a = match({ targetLevelMin: 1, targetLevelMax: 2 });
    const b = match({ targetLevelMin: 4, targetLevelMax: 6 });
    const c = match({ targetLevelMin: 5, targetLevelMax: 7 });
    expect(filterMatches([a, b, c], { ...STATE, fMin: 5, fMax: 6 }, CTX)).toEqual([b, c]);
  });

  it('aucun filtre actif → la liste entière, sans copie inutile de la logique', () => {
    const ms = [match(), match({ full: true })];
    expect(filterMatches(ms, STATE, CTX)).toEqual(ms);
  });
});

describe('prefToFilterState', () => {
  const pref: PartiesFilterPref = {
    fMin: 3, fMax: 5, kindFilter: 'friendly', genderFilter: 'MIXED', availability: 'free',
    sport: 'tennis', timeOfDay: 'evening', hourFrom: null, hourTo: null,
  };

  it('reprend les six critères mémorisés', () => {
    const s = prefToFilterState(pref);
    expect(s).toMatchObject({ fMin: 3, fMax: 5, kindFilter: 'friendly', genderFilter: 'MIXED', availability: 'free', sport: 'tennis' });
    expect(s.when.timeOfDay).toBe('evening');
  });

  it('ne pose JAMAIS de jour : il n’est pas mémorisé', () => {
    const s = prefToFilterState(pref);
    expect(s.when.dayPreset).toBeNull();
    expect(s.when.dayFrom).toBeNull();
    expect(s.when.dayTo).toBeNull();
  });

  it('reprend une plage horaire personnalisée', () => {
    const s = prefToFilterState({ ...pref, timeOfDay: 'all', hourFrom: '18:00', hourTo: '20:00' });
    expect(s.when.hourFrom).toBe('18:00');
    expect(s.when.hourTo).toBe('20:00');
  });
});

describe('partiesFilterSummary', () => {
  it('nomme les critères actifs, dans l’ordre de la barre de filtres', () => {
    const s: PartiesFilterState = {
      ...STATE, fMin: 3.5, fMax: 5.5, availability: 'free',
    };
    expect(partiesFilterSummary(s, CTX)).toEqual(['Niveau 3,5–5,5', 'Places libres']);
  });

  it('nomme le sport par son nom, jamais par sa clé', () => {
    expect(partiesFilterSummary({ ...STATE, sport: 'tennis' }, CTX)).toEqual(['Tennis']);
  });

  it('n’annonce pas un critère que sa garde a rendu inerte', () => {
    const s = { ...STATE, fMin: 3, fMax: 5, kindFilter: 'friendly' as const };
    expect(partiesFilterSummary(s, { ...CTX, levelEnabled: false })).toEqual([]);
  });

  it('rien de réglé → aucun libellé', () => {
    expect(partiesFilterSummary(STATE, CTX)).toEqual([]);
  });
});
