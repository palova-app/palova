import { releasePhrase, quotaPhrase, offPeakPhrase, sportsPhrase, cutoffPhrase } from '../playerHelp/format';

describe('releasePhrase — ouverture des créneaux', () => {
  it('DAY_AT_HOUR nomme l’heure', () => {
    expect(releasePhrase({ mode: 'DAY_AT_HOUR', publicHour: 8, memberHour: 7, publicDays: 7, memberDays: 14 }))
      .toContain('8 h');
  });

  it('ROLLING_SLOT ne parle PAS d’heure d’ouverture', () => {
    const p = releasePhrase({ mode: 'ROLLING_SLOT', publicHour: 8, memberHour: 7, publicDays: 7, memberDays: 14 });
    expect(p).not.toContain('8 h');
    expect(p).toMatch(/au fil de l|créneau par créneau/i);
  });

  it('WINDOW_SHIFT est traité explicitement (pas confondu avec DAY_AT_HOUR)', () => {
    const p = releasePhrase({ mode: 'WINDOW_SHIFT', publicHour: 8, memberHour: 7, publicDays: 7, memberDays: 14 });
    expect(p).toMatch(/j\+|jusqu.*à/i);
  });

  it('mentionne l’avance des abonnés quand elle diffère', () => {
    expect(releasePhrase({ mode: 'DAY_AT_HOUR', publicHour: 8, memberHour: 7, publicDays: 7, memberDays: 14 }))
      .toContain('7 h');
  });

  it('ne mentionne pas les abonnés quand les deux heures sont identiques', () => {
    const p = releasePhrase({ mode: 'DAY_AT_HOUR', publicHour: 8, memberHour: 8, publicDays: 7, memberDays: 7 });
    expect(p.match(/8 h/g)!.length).toBe(1);
  });
});

describe('quotaPhrase', () => {
  it('rend le vrai chiffre, abonné et non-abonné', () => {
    const p = quotaPhrase({ model: 'UPCOMING', subscriber: { peak: 5, offPeak: null }, nonSubscriber: { peak: 2, offPeak: 4 } });
    expect(p).toContain('2');
    expect(p).toContain('5');
  });

  it('dit « illimité » pour une limite nulle', () => {
    const p = quotaPhrase({ model: 'WEEKLY', subscriber: { peak: null, offPeak: null }, nonSubscriber: { peak: 3, offPeak: null } });
    expect(p).toMatch(/illimit/i);
  });

  it('parle de semaine en WEEKLY et de réservations à venir en UPCOMING', () => {
    expect(quotaPhrase({ model: 'WEEKLY', subscriber: { peak: 3, offPeak: null }, nonSubscriber: { peak: 3, offPeak: null } })).toMatch(/semaine/i);
    expect(quotaPhrase({ model: 'UPCOMING', subscriber: { peak: 3, offPeak: null }, nonSubscriber: { peak: 3, offPeak: null } })).toMatch(/à venir/i);
  });

  it('null → phrase « pas de limite »', () => {
    expect(quotaPhrase(null)).toMatch(/aucune limite|pas de limite/i);
  });
});

describe('offPeakPhrase', () => {
  it('liste les plages par jour', () => {
    expect(offPeakPhrase({ 1: [{ start: 9, end: 12 }], 3: [{ start: 14, end: 17 }] }))
      .toMatch(/lundi.*9 h.*12 h/i);
  });

  it('null → dit que tout est en heures pleines', () => {
    expect(offPeakPhrase(null)).toMatch(/pleines/i);
  });
});

describe('sportsPhrase', () => {
  it('énumère sports et durées', () => {
    const p = sportsPhrase([{ key: 'padel', name: 'Padel', durations: [60, 90] }, { key: 'squash', name: 'Squash', durations: [30] }]);
    expect(p).toContain('Padel');
    expect(p).toContain('Squash');
    expect(p).toMatch(/1 h|60/);
  });
});

describe('cutoffPhrase (repris du socle)', () => {
  it('0 h → jusqu’au début du créneau', () => {
    expect(cutoffPhrase(0)).toMatch(/début du créneau/);
  });
  it('4 h → 4 h avant', () => {
    expect(cutoffPhrase(4)).toContain('4 h');
  });
});
