import { timeCatalog, buildTimeOptions, DEFAULT_TIME_MIN, DEFAULT_TIME_MAX, DEFAULT_TIME_STEP } from '../../../lib/booking/timeCatalog';

describe('timeCatalog', () => {
  it('génère 06:00 → 23:45 par pas de 15 min (72 entrées)', () => {
    const cat = timeCatalog();
    expect(cat[0]).toBe('06:00');
    expect(cat[cat.length - 1]).toBe('23:45');
    expect(cat).toHaveLength(72);
  });

  it('respecte des bornes et un pas personnalisés', () => {
    expect(timeCatalog('09:00', '10:00', 30)).toEqual(['09:00', '09:30', '10:00']);
  });

  it('les défauts exportés correspondent au catalogue par défaut', () => {
    expect(DEFAULT_TIME_MIN).toBe('06:00');
    expect(DEFAULT_TIME_MAX).toBe('23:45');
    expect(DEFAULT_TIME_STEP).toBe(15);
    // Vérifier que les défauts s'alimentent réellement dans le catalogue
    expect(timeCatalog()[0]).toBe(DEFAULT_TIME_MIN);
    expect(timeCatalog()[timeCatalog().length - 1]).toBe(DEFAULT_TIME_MAX);
  });
});

describe('buildTimeOptions', () => {
  const cat = timeCatalog('09:00', '10:00', 30); // ['09:00', '09:30', '10:00']

  it('valeur dans le catalogue : renvoie le catalogue tel quel, aucune entrée extra', () => {
    const opts = buildTimeOptions(cat, '09:30');
    expect(opts).toEqual([
      { time: '09:00', extra: false },
      { time: '09:30', extra: false },
      { time: '10:00', extra: false },
    ]);
  });

  it('valeur hors catalogue : apparaît en tête, marquée extra', () => {
    const opts = buildTimeOptions(cat, '09:07');
    expect(opts[0]).toEqual({ time: '09:07', extra: true });
    expect(opts).toHaveLength(4);
    expect(opts.slice(1)).toEqual([
      { time: '09:00', extra: false },
      { time: '09:30', extra: false },
      { time: '10:00', extra: false },
    ]);
  });

  it('valeur vide : pas d\'entrée extra ajoutée', () => {
    expect(buildTimeOptions(cat, '')).toEqual([
      { time: '09:00', extra: false },
      { time: '09:30', extra: false },
      { time: '10:00', extra: false },
    ]);
  });
});
