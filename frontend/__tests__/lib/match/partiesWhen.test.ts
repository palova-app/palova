import {
  DAY_PRESETS, TIME_OF_DAY_OPTIONS, OFF_PEAK_OPTIONS, TIME_OF_DAY_VALUES, WHEN_DEFAULT,
  dayFilterActive, hourFilterActive, resolveDayRange, resolveHourRange,
  matchInWhen, todayKeyFor, clubHasOffPeakHours, whenChipLabel,
  type WhenFilterState,
} from '@/lib/match/partiesWhen';

const base: WhenFilterState = { ...WHEN_DEFAULT };

describe('DAY_PRESETS / TIME_OF_DAY_OPTIONS', () => {
  it('trois préréglages de jour, quatre tranches horaires (dont « Toute la journée »)', () => {
    expect(DAY_PRESETS.map((p) => p.key)).toEqual(['today', 'tomorrow', 'thisWeek']);
    expect(TIME_OF_DAY_OPTIONS.map((p) => p.key)).toEqual(['all', 'morning', 'afternoon', 'evening']);
  });
});

describe('dayFilterActive / hourFilterActive', () => {
  it('état par défaut : rien d’actif', () => {
    expect(dayFilterActive(base)).toBe(false);
    expect(hourFilterActive(base)).toBe(false);
  });
  it('un préréglage de jour compte', () => {
    expect(dayFilterActive({ ...base, dayPreset: 'today' })).toBe(true);
  });
  it('une plage de jours custom compte, même sans préréglage', () => {
    expect(dayFilterActive({ ...base, dayFrom: '2026-09-10' })).toBe(true);
    expect(dayFilterActive({ ...base, dayTo: '2026-09-10' })).toBe(true);
  });
  it('une tranche horaire non « all » compte', () => {
    expect(hourFilterActive({ ...base, timeOfDay: 'evening' })).toBe(true);
  });
  it('une plage d’heures custom compte, indépendamment de timeOfDay', () => {
    expect(hourFilterActive({ ...base, hourFrom: '18:00', hourTo: '21:00' })).toBe(true);
  });
});

describe('resolveDayRange — fenêtre de jours (clés YYYY-MM-DD, bornes incluses)', () => {
  const today = '2026-09-01'; // mardi

  it('aucun filtre → null (pas de fenêtre)', () => {
    expect(resolveDayRange(base, today)).toBeNull();
  });

  it('« today » : un seul jour', () => {
    expect(resolveDayRange({ ...base, dayPreset: 'today' }, today)).toEqual({ from: '2026-09-01', to: '2026-09-01' });
  });

  it('« tomorrow » : le jour suivant, un seul jour', () => {
    expect(resolveDayRange({ ...base, dayPreset: 'tomorrow' }, today)).toEqual({ from: '2026-09-02', to: '2026-09-02' });
  });

  it('« thisWeek » : jusqu’au dimanche INCLUS (mardi → dimanche = 5 jours plus tard)', () => {
    expect(resolveDayRange({ ...base, dayPreset: 'thisWeek' }, today)).toEqual({ from: '2026-09-01', to: '2026-09-06' });
  });

  it('« thisWeek » un dimanche : la fenêtre s’arrête au jour même (pas de semaine suivante)', () => {
    expect(resolveDayRange({ ...base, dayPreset: 'thisWeek' }, '2026-09-06')).toEqual({ from: '2026-09-06', to: '2026-09-06' });
  });

  it('une plage explicite prime sur le préréglage', () => {
    expect(resolveDayRange({ ...base, dayPreset: 'today', dayFrom: '2026-09-10', dayTo: '2026-09-12' }, today))
      .toEqual({ from: '2026-09-10', to: '2026-09-12' });
  });

  it('dayFrom seul (dayTo null) : pas de borne haute', () => {
    expect(resolveDayRange({ ...base, dayFrom: '2026-09-10' }, today)).toEqual({ from: '2026-09-10', to: null });
  });
});

describe('resolveHourRange — PARTITION de la journée, sans trou ni chevauchement', () => {
  it('« all » → null (journée entière)', () => {
    expect(resolveHourRange(base)).toBeNull();
  });
  it('matin : minuit à 11h59', () => {
    expect(resolveHourRange({ ...base, timeOfDay: 'morning' })).toEqual({ from: 0, to: 719 });
  });
  it('après-midi : 12h00 à 17h59', () => {
    expect(resolveHourRange({ ...base, timeOfDay: 'afternoon' })).toEqual({ from: 720, to: 1079 });
  });
  it('soir : 18h00 à 23h59', () => {
    expect(resolveHourRange({ ...base, timeOfDay: 'evening' })).toEqual({ from: 1080, to: 1439 });
  });
  it('une plage custom prime sur timeOfDay', () => {
    expect(resolveHourRange({ ...base, timeOfDay: 'morning', hourFrom: '18:00', hourTo: '21:00' }))
      .toEqual({ from: 1080, to: 1260 });
  });
});

describe('matchInWhen — jour et tranche : la partie COMMENCE dans la fenêtre', () => {
  const tz = 'Europe/Paris'; // été = UTC+2
  const today = '2026-07-16';
  const club = { timezone: tz, offPeakHours: null };
  const at = (iso: string) => ({ startTime: iso, endTime: iso });

  it('13h59 tombe en Après-midi, pas en Matin — la partition n’a pas de trou', () => {
    const iso = '2026-07-16T11:59:00.000Z'; // 13:59 locale
    expect(matchInWhen(at(iso), club, { ...base, timeOfDay: 'afternoon' }, today)).toBe(true);
    expect(matchInWhen(at(iso), club, { ...base, timeOfDay: 'morning' }, today)).toBe(false);
  });

  it('12h00 pile tombe en Après-midi, pas en Matin', () => {
    const iso = '2026-07-16T10:00:00.000Z'; // 12:00 locale
    expect(matchInWhen(at(iso), club, { ...base, timeOfDay: 'afternoon' }, today)).toBe(true);
    expect(matchInWhen(at(iso), club, { ...base, timeOfDay: 'morning' }, today)).toBe(false);
  });

  it('une partie de 18h qui dure jusqu’à 19h30 passe le filtre Soir (elle COMMENCE à 18h)', () => {
    const iso = '2026-07-16T16:00:00.000Z'; // 18:00 locale — fin à 19h30, hors périmètre du prédicat
    expect(matchInWhen(at(iso), club, { ...base, timeOfDay: 'evening' }, today)).toBe(true);
  });

  it('combine jour et heure : hors jour → false même si l’heure correspond', () => {
    const iso = '2026-07-16T16:00:00.000Z'; // 18:00 le 16/07
    expect(matchInWhen(at(iso), club, { ...base, dayPreset: 'tomorrow', timeOfDay: 'evening' }, today)).toBe(false);
  });

  it('fuseau DIFFÉRENT de celui du poste de test : le club fait foi', () => {
    // 23:30 UTC le 15/07 = 11:30 le 16/07 à Auckland (UTC+12, hiver austral) — mais encore
    // 16:30 le 15/07 à Los Angeles (UTC-7, été) : deux fuseaux, deux jours calendaires
    // différents pour le MÊME instant. Si le calcul ignorait le fuseau du club, ce test
    // échouerait forcément d'un côté ou de l'autre.
    const iso = '2026-07-15T23:30:00.000Z';
    expect(matchInWhen(at(iso), { timezone: 'Pacific/Auckland', offPeakHours: null }, { ...base, dayPreset: 'today' }, '2026-07-16')).toBe(true);
    expect(matchInWhen(at(iso), { timezone: 'America/Los_Angeles', offPeakHours: null }, { ...base, dayPreset: 'today' }, '2026-07-16')).toBe(false);
  });
});

describe('clubHasOffPeakHours — la facette n’existe que si le club s’en sert', () => {
  it('rien de configuré → false', () => {
    expect(clubHasOffPeakHours(null)).toBe(false);
    expect(clubHasOffPeakHours(undefined)).toBe(false);
    expect(clubHasOffPeakHours({})).toBe(false);
  });
  it('des jours présents mais tous vides → false', () => {
    expect(clubHasOffPeakHours({ 1: [], 2: [] })).toBe(false);
  });
  it('au moins une plage sur un jour → true', () => {
    expect(clubHasOffPeakHours({ 1: [], 3: [{ start: 12, end: 14 }] })).toBe(true);
  });
});

describe('resolveHourRange — creuses/pleines ne sont PAS une plage de minutes', () => {
  it('« offPeak » et « peak » rendent null : ce sont des plages par JOUR DE SEMAINE, pas une fenêtre', () => {
    expect(resolveHourRange({ ...WHEN_DEFAULT, timeOfDay: 'offPeak' })).toBeNull();
    expect(resolveHourRange({ ...WHEN_DEFAULT, timeOfDay: 'peak' })).toBeNull();
  });
  it('mais elles comptent comme filtre actif', () => {
    expect(hourFilterActive({ ...WHEN_DEFAULT, timeOfDay: 'offPeak' })).toBe(true);
    expect(hourFilterActive({ ...WHEN_DEFAULT, timeOfDay: 'peak' })).toBe(true);
  });
});

describe('matchInWhen — Creuses suit la règle des TARIFS, pas « commence dans la fenêtre »', () => {
  const tz = 'Europe/Paris';
  const today = '2026-07-13'; // lundi
  const club = { timezone: tz, offPeakHours: { 1: [{ start: 12, end: 14 }] } };
  // 12h30 → 13h30 locales : entièrement creux.
  const creuse = { startTime: '2026-07-13T10:30:00.000Z', endTime: '2026-07-13T11:30:00.000Z' };
  // 13h30 → 14h30 : COMMENCE en creux, finit en plein.
  const debordante = { startTime: '2026-07-13T11:30:00.000Z', endTime: '2026-07-13T12:30:00.000Z' };

  it('une partie entièrement creuse passe « Creuses »', () => {
    expect(matchInWhen(creuse, club, { ...WHEN_DEFAULT, timeOfDay: 'offPeak' }, today)).toBe(true);
  });

  // ⚠️ LE test de garde de l'exception de règle : ne pas « aligner » ce cas sur la règle
  // « commence dans la fenêtre » du reste du groupe Quand — il serait alors annoncé creux et
  // facturé plein.
  it('une partie qui COMMENCE en creux mais déborde en plein est PLEINE', () => {
    expect(matchInWhen(debordante, club, { ...WHEN_DEFAULT, timeOfDay: 'offPeak' }, today)).toBe(false);
    expect(matchInWhen(debordante, club, { ...WHEN_DEFAULT, timeOfDay: 'peak' }, today)).toBe(true);
  });

  it('« Pleines » écarte la partie creuse', () => {
    expect(matchInWhen(creuse, club, { ...WHEN_DEFAULT, timeOfDay: 'peak' }, today)).toBe(false);
  });

  it('club sans heures creuses : « Creuses » ne retient rien, « Pleines » retient tout', () => {
    const nu = { timezone: tz, offPeakHours: null };
    expect(matchInWhen(creuse, nu, { ...WHEN_DEFAULT, timeOfDay: 'offPeak' }, today)).toBe(false);
    expect(matchInWhen(creuse, nu, { ...WHEN_DEFAULT, timeOfDay: 'peak' }, today)).toBe(true);
  });

  it('le jour continue de s’appliquer par-dessus', () => {
    expect(matchInWhen(creuse, club, { ...WHEN_DEFAULT, dayPreset: 'tomorrow', timeOfDay: 'offPeak' }, today)).toBe(false);
  });

  it('une plage d’heures custom PRIME sur creuses/pleines', () => {
    // 12h30 tombe dans 12h→13h : retenu, quelle que soit la valeur de timeOfDay.
    expect(matchInWhen(creuse, club, { ...WHEN_DEFAULT, timeOfDay: 'peak', hourFrom: '12:00', hourTo: '13:00' }, today)).toBe(true);
  });
});

describe('whenChipLabel — ce que porte la puce Quand une fois réglée', () => {
  it('rien de réglé → null (la puce affiche son nom)', () => {
    expect(whenChipLabel(WHEN_DEFAULT)).toBeNull();
  });
  it('jour seul', () => {
    expect(whenChipLabel({ ...WHEN_DEFAULT, dayPreset: 'tomorrow' })).toBe('Demain');
  });
  it('heure seule', () => {
    expect(whenChipLabel({ ...WHEN_DEFAULT, timeOfDay: 'evening' })).toBe('Soir');
    expect(whenChipLabel({ ...WHEN_DEFAULT, timeOfDay: 'offPeak' })).toBe('Creuses');
  });
  it('les deux, joints par un point médian', () => {
    expect(whenChipLabel({ ...WHEN_DEFAULT, dayPreset: 'tomorrow', timeOfDay: 'evening' })).toBe('Demain · Soir');
  });
  it('plage d’heures custom', () => {
    expect(whenChipLabel({ ...WHEN_DEFAULT, hourFrom: '18:00', hourTo: '21:00' })).toBe('18h → 21h');
  });
  it('plage de dates custom', () => {
    expect(whenChipLabel({ ...WHEN_DEFAULT, dayFrom: '2026-09-10', dayTo: '2026-09-12' })).toBe('10 sept. → 12 sept.');
  });

  // ⚠️ Une préférence mémorisée par un mock de test (ou une version antérieure du localStorage,
  // relue SANS le repli que `loadPartiesFilterPref` applique en production) peut porter un
  // `timeOfDay`/`dayPreset` non reconnu (`undefined` typiquement). Ne jamais planter dessus.
  it('valeur non reconnue (état partiel/mocké) : ignorée, jamais de crash', () => {
    expect(whenChipLabel({ ...WHEN_DEFAULT, timeOfDay: undefined as never })).toBeNull();
    expect(whenChipLabel({ ...WHEN_DEFAULT, dayPreset: 'unknown' as never })).toBeNull();
  });
});

describe('DAY_PRESETS / TIME_OF_DAY_OPTIONS / OFF_PEAK_OPTIONS', () => {
  it('l’axe heure au complet (offert seulement si le club a des heures creuses)', () => {
    expect(OFF_PEAK_OPTIONS.map((p) => p.key)).toEqual(['offPeak', 'peak']);
    expect(TIME_OF_DAY_VALUES).toEqual(['all', 'morning', 'afternoon', 'evening', 'offPeak', 'peak']);
  });
});

describe('todayKeyFor', () => {
  it('dérive la clé du jour depuis un timestamp ms, dans le fuseau donné', () => {
    const nowMs = new Date('2026-07-16T05:30:00.000Z').getTime(); // 07:30 à Paris
    expect(todayKeyFor(nowMs, 'Europe/Paris')).toBe('2026-07-16');
    // Même instant, veille à Los Angeles (UTC-7 en été) : 22:30 le 15.
    expect(todayKeyFor(nowMs, 'America/Los_Angeles')).toBe('2026-07-15');
  });
});
