import { blockWindows, hostDays, defaultWindow, MAX_BLOCKS, BlockWindow, durationBetween } from '../courtBlocks';

const TZ = 'Europe/Paris';
const at = (iso: string) => new Date(iso);

describe('hostDays', () => {
  it('rend les dates locales du club, bornes incluses', () => {
    // 14 mars 09:00 → 15 mars 18:00 (Paris, hiver = UTC+1)
    expect(hostDays(at('2026-03-14T08:00:00Z'), at('2026-03-15T17:00:00Z'), TZ))
      .toEqual(['2026-03-14', '2026-03-15']);
  });

  it('rend un seul jour quand début et fin sont le même jour local', () => {
    expect(hostDays(at('2026-03-14T08:00:00Z'), at('2026-03-14T17:00:00Z'), TZ))
      .toEqual(['2026-03-14']);
  });

  it('compte les jours dans le fuseau du CLUB, pas en UTC', () => {
    // 22:30 UTC le 14 = 00:30 locale le 15 à Paris (été)
    expect(hostDays(at('2026-06-14T22:30:00Z'), at('2026-06-14T23:00:00Z'), TZ))
      .toEqual(['2026-06-15']);
  });

  it('lève VALIDATION_ERROR si la fin précède le début', () => {
    expect(() => hostDays(at('2026-03-15T08:00:00Z'), at('2026-03-14T08:00:00Z'), TZ))
      .toThrow('VALIDATION_ERROR');
  });

  it('lève VALIDATION_ERROR au-delà d une année', () => {
    expect(() => hostDays(at('2026-01-01T08:00:00Z'), at('2027-06-01T08:00:00Z'), TZ))
      .toThrow('VALIDATION_ERROR');
  });

  it('ne saute aucun jour à travers une avance de printemps (jour de 23h)', () => {
    // DST 2026 commence le dimanche 29 mars (02:00 → 03:00 CET→CEST) : le 29 ne fait que 23h.
    // Un curseur qui accumule des HEURES réelles (au lieu d'un jour calendaire) dérive et
    // dépasse la borne de fin avant d'avoir compté le 3ᵉ jour.
    expect(hostDays(at('2026-03-27T23:00:00Z'), at('2026-03-29T22:00:00Z'), TZ))
      .toEqual(['2026-03-28', '2026-03-29', '2026-03-30']);
  });
});

describe('blockWindows', () => {
  const base = {
    startTime: at('2026-03-14T08:00:00Z'), // 09:00 Paris
    endTime:   at('2026-03-15T17:00:00Z'), // 18:00 Paris
    fromHm: '09:00', toHm: '18:00', tz: TZ,
  };

  it('pose un intervalle par jour et par terrain, ordre jour puis terrain', () => {
    const w = blockWindows({ ...base, resourceIds: ['c1', 'c2', 'c3'] });
    expect(w).toHaveLength(6);
    expect(w.map((x: BlockWindow) => `${x.day}|${x.resourceId}`)).toEqual([
      '2026-03-14|c1', '2026-03-14|c2', '2026-03-14|c3',
      '2026-03-15|c1', '2026-03-15|c2', '2026-03-15|c3',
    ]);
  });

  it('applique la plage en heure LOCALE', () => {
    const [w] = blockWindows({ ...base, resourceIds: ['c1'] });
    expect(w.startUtc.toISOString()).toBe('2026-03-14T08:00:00.000Z'); // 09:00 Paris, hiver
    expect(w.endUtc.toISOString()).toBe('2026-03-14T17:00:00.000Z');   // 18:00 Paris
  });

  it('reste à l heure locale à travers un changement d heure (DST)', () => {
    // DST 2026 se termine le dimanche 25 octobre : le 24 est en UTC+2, le 25 en UTC+1.
    const w = blockWindows({
      resourceIds: ['c1'],
      startTime: at('2026-10-24T07:00:00Z'), // 09:00 Paris (été)
      endTime:   at('2026-10-25T17:00:00Z'), // 18:00 Paris (hiver)
      fromHm: '09:00', toHm: '18:00', tz: TZ,
    });
    expect(w).toHaveLength(2);
    expect(w[0].startUtc.toISOString()).toBe('2026-10-24T07:00:00.000Z'); // UTC+2
    expect(w[0].endUtc.toISOString()).toBe('2026-10-24T16:00:00.000Z');
    expect(w[1].startUtc.toISOString()).toBe('2026-10-25T08:00:00.000Z'); // UTC+1
    expect(w[1].endUtc.toISOString()).toBe('2026-10-25T17:00:00.000Z');
  });

  it('traite « 24:00 » comme minuit du lendemain', () => {
    const [w] = blockWindows({
      resourceIds: ['c1'],
      startTime: at('2026-06-15T18:00:00Z'), endTime: at('2026-06-15T19:00:00Z'),
      fromHm: '20:00', toHm: '24:00', tz: TZ,
    });
    expect(w.startUtc.toISOString()).toBe('2026-06-15T18:00:00.000Z'); // 20:00 Paris (été)
    expect(w.endUtc.toISOString()).toBe('2026-06-15T22:00:00.000Z');   // 00:00 le 16
  });

  it('rend un tableau vide sans terrain (rien à poser, ce n est pas une erreur)', () => {
    expect(blockWindows({ ...base, resourceIds: [] })).toEqual([]);
  });

  it('refuse une plage dont la fin ne suit pas le début (minuit traversé compris)', () => {
    expect(() => blockWindows({ ...base, resourceIds: ['c1'], fromHm: '22:00', toHm: '02:00' }))
      .toThrow('VALIDATION_ERROR');
    expect(() => blockWindows({ ...base, resourceIds: ['c1'], fromHm: '18:00', toHm: '18:00' }))
      .toThrow('VALIDATION_ERROR');
  });

  it('refuse une heure illisible', () => {
    expect(() => blockWindows({ ...base, resourceIds: ['c1'], fromHm: '9h', toHm: '18:00' }))
      .toThrow('VALIDATION_ERROR');
    expect(() => blockWindows({ ...base, resourceIds: ['c1'], fromHm: '09:00', toHm: '24:30' }))
      .toThrow('VALIDATION_ERROR');
    expect(() => blockWindows({ ...base, resourceIds: ['c1'], fromHm: '25:00', toHm: '26:00' }))
      .toThrow('VALIDATION_ERROR');
  });

  it('refuse au-delà de MAX_BLOCKS intervalles', () => {
    const many = Array.from({ length: 5 }, (_, i) => `c${i}`);
    expect(() => blockWindows({
      resourceIds: many,
      startTime: at('2026-03-01T08:00:00Z'),
      endTime:   at('2026-06-01T17:00:00Z'), // ~93 jours × 5 = 465 > 200
      fromHm: '09:00', toHm: '18:00', tz: TZ,
    })).toThrow('VALIDATION_ERROR');
    expect(MAX_BLOCKS).toBe(200);
  });
});

describe('defaultWindow', () => {
  it('reprend les heures locales de l épreuve', () => {
    expect(defaultWindow(at('2026-03-14T08:00:00Z'), at('2026-03-15T17:00:00Z'), TZ))
      .toEqual({ fromHm: '09:00', toHm: '18:00' });
  });

  it('retombe sur 09:00–18:00 sans heure de fin', () => {
    expect(defaultWindow(at('2026-03-14T08:00:00Z'), null, TZ))
      .toEqual({ fromHm: '09:00', toHm: '18:00' });
  });

  it('retombe sur 09:00–18:00 si la fin est plus tôt dans la journée que le début', () => {
    // 20:00 → lendemain 08:00 : la plage dérivée serait inversée.
    expect(defaultWindow(at('2026-03-14T19:00:00Z'), at('2026-03-15T07:00:00Z'), TZ))
      .toEqual({ fromHm: '09:00', toHm: '18:00' });
  });
});

describe('durationBetween', () => {
  it('rend la difference en minutes', () => {
    expect(durationBetween('09:00', '18:00')).toBe(540);
    expect(durationBetween('20:00', '22:30')).toBe(150);
  });

  it('traite « 24:00 » comme minuit du lendemain', () => {
    expect(durationBetween('20:00', '24:00')).toBe(240);
  });

  it('refuse une fin qui ne suit pas le debut', () => {
    expect(() => durationBetween('18:00', '18:00')).toThrow('VALIDATION_ERROR');
    expect(() => durationBetween('22:00', '09:00')).toThrow('VALIDATION_ERROR');
  });

  it('refuse une heure illisible', () => {
    expect(() => durationBetween('9h', '18:00')).toThrow('VALIDATION_ERROR');
    expect(() => durationBetween('09:00', '24:30')).toThrow('VALIDATION_ERROR');
  });
});
