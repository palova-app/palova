import { weeklyOccurrences, MAX_OCCURRENCES } from '../recurrence';

const base = { weekday: 2, startLocal: '18:00', durationMin: 90, tz: 'Europe/Paris' }; // mardi

describe('weeklyOccurrences', () => {
  it('génère une occurrence par semaine entre startDate et endDate (bornes incluses)', () => {
    const { occurrences } = weeklyOccurrences({ ...base, startDate: '2026-06-02', endDate: '2026-06-16' });
    expect(occurrences).toHaveLength(3);
  });

  it('avance jusqu au premier weekday si startDate ne tombe pas dessus', () => {
    const { occurrences } = weeklyOccurrences({ ...base, startDate: '2026-06-01', endDate: '2026-06-02' });
    expect(occurrences).toHaveLength(1);
    expect(occurrences[0].startUtc.toISOString()).toBe('2026-06-02T16:00:00.000Z'); // 18:00 Paris (été = UTC+2)
  });

  it('calcule la fin via durationMin', () => {
    const { occurrences } = weeklyOccurrences({ ...base, startDate: '2026-06-02', endDate: '2026-06-02' });
    expect(occurrences[0].endUtc.toISOString()).toBe('2026-06-02T17:30:00.000Z'); // +90 min
  });

  it('reste à l heure locale à travers un changement d heure (DST)', () => {
    const { occurrences } = weeklyOccurrences({ weekday: 5, startLocal: '10:00', durationMin: 60, tz: 'Europe/Paris', startDate: '2026-10-23', endDate: '2026-10-30' });
    expect(occurrences).toHaveLength(2);
    expect(occurrences[0].startUtc.toISOString()).toBe('2026-10-23T08:00:00.000Z'); // été UTC+2
    expect(occurrences[1].startUtc.toISOString()).toBe('2026-10-30T09:00:00.000Z'); // hiver UTC+1
  });

  it('rejette VALIDATION_ERROR si endDate < startDate', () => {
    expect(() => weeklyOccurrences({ ...base, startDate: '2026-06-16', endDate: '2026-06-02' })).toThrow('VALIDATION_ERROR');
  });

  it('rejette VALIDATION_ERROR si aucune occurrence dans l intervalle', () => {
    expect(() => weeklyOccurrences({ ...base, startDate: '2026-06-03', endDate: '2026-06-04' })).toThrow('VALIDATION_ERROR');
  });

  it('rejette VALIDATION_ERROR sur weekday/heure/durée invalides', () => {
    expect(() => weeklyOccurrences({ ...base, weekday: 0, startDate: '2026-06-02', endDate: '2026-06-09' })).toThrow('VALIDATION_ERROR');
    expect(() => weeklyOccurrences({ ...base, startLocal: '25:00', startDate: '2026-06-02', endDate: '2026-06-09' })).toThrow('VALIDATION_ERROR');
    expect(() => weeklyOccurrences({ ...base, durationMin: 0, startDate: '2026-06-02', endDate: '2026-06-09' })).toThrow('VALIDATION_ERROR');
  });

  it('rejette SERIES_TOO_LONG au-delà de MAX_OCCURRENCES', () => {
    const end = '2027-08-10'; // > 60 mardis après 2026-06-02
    expect(() => weeklyOccurrences({ ...base, startDate: '2026-06-02', endDate: end })).toThrow('SERIES_TOO_LONG');
    expect(MAX_OCCURRENCES).toBe(60);
  });

  describe('périodes d exclusion', () => {
    it('une date isolée exclue retire exactement cette occurrence', () => {
      // 4 mardis entre 02/06 et 23/06 (02, 09, 16, 23) — on exclut le 09.
      const { occurrences, excludedDates } = weeklyOccurrences({
        ...base, startDate: '2026-06-02', endDate: '2026-06-23',
        excludedPeriods: [{ start: '2026-06-09', end: '2026-06-09' }],
      });
      expect(occurrences).toHaveLength(3);
      expect(occurrences.map((o) => o.startUtc.toISOString())).not.toContain('2026-06-09T16:00:00.000Z');
      expect(excludedDates).toEqual(['2026-06-09']);
    });

    it('une période multi-semaines retire plusieurs occurrences', () => {
      // mardis 02, 09, 16, 23, 30 juin — on exclut du 08 au 17 (couvre le 09 et le 16).
      const { occurrences, excludedDates } = weeklyOccurrences({
        ...base, startDate: '2026-06-02', endDate: '2026-06-30',
        excludedPeriods: [{ start: '2026-06-08', end: '2026-06-17' }],
      });
      expect(occurrences).toHaveLength(3);
      expect(excludedDates).toEqual(['2026-06-09', '2026-06-16']);
    });

    it('les dates exclues ne comptent pas dans le plafond de MAX_OCCURRENCES', () => {
      // 2026-06-02 → 2027-08-04 = 62 mardis bruts (au-delà du plafond de 60 sans exclusion).
      // On exclut 6 mardis consécutifs (05,12,19,26 jan + 02,09 fév 2027) → 56 générées.
      const start = '2026-06-02';
      const end = '2027-08-04';
      const excludedPeriods = [{ start: '2027-01-05', end: '2027-02-09' }];
      expect(() => weeklyOccurrences({ ...base, startDate: start, endDate: end })).toThrow('SERIES_TOO_LONG');
      const { occurrences, excludedDates } = weeklyOccurrences({ ...base, startDate: start, endDate: end, excludedPeriods });
      expect(excludedDates).toHaveLength(6);
      expect(occurrences).toHaveLength(56);
    });

    it('rejette VALIDATION_ERROR si une période a un format de date invalide', () => {
      expect(() => weeklyOccurrences({
        ...base, startDate: '2026-06-02', endDate: '2026-06-23',
        excludedPeriods: [{ start: '09/06/2026', end: '2026-06-09' }],
      })).toThrow('VALIDATION_ERROR');
    });

    it('rejette VALIDATION_ERROR si end < start dans une période', () => {
      expect(() => weeklyOccurrences({
        ...base, startDate: '2026-06-02', endDate: '2026-06-23',
        excludedPeriods: [{ start: '2026-06-16', end: '2026-06-09' }],
      })).toThrow('VALIDATION_ERROR');
    });

    it('rejette VALIDATION_ERROR si toutes les occurrences sont exclues', () => {
      expect(() => weeklyOccurrences({
        ...base, startDate: '2026-06-02', endDate: '2026-06-02',
        excludedPeriods: [{ start: '2026-06-02', end: '2026-06-02' }],
      })).toThrow('VALIDATION_ERROR');
    });

    it('rejette VALIDATION_ERROR si une période contient une date calendaire invalide (ex: 30 fevrier)', () => {
      expect(() => weeklyOccurrences({
        ...base, startDate: '2026-06-02', endDate: '2026-06-23',
        excludedPeriods: [{ start: '2026-02-30', end: '2026-02-30' }],
      })).toThrow('VALIDATION_ERROR');
    });

    it('borne le nombre d iterations meme avec une tres large periode exclue (pas de boucle quasi illimitee)', () => {
      // Span sur 12 ans (627 Tuesdays total), on exclut 613, garde 14 occurrences.
      // Itérations brutes: 627, qui dépasse MAX_ITERATIONS (600), donc le garde-fou doit déclencher SERIES_TOO_LONG.
      // Les 14 occurrences générées <= 60, donc ce n'est pas l'ancien check `out.length > MAX_OCCURRENCES` qui déclenche.
      const started = Date.now();
      expect(() => weeklyOccurrences({
        ...base,
        startDate: '2026-06-02',
        endDate: '2038-06-02',
        excludedPeriods: [{ start: '2026-06-02', end: '2038-03-01' }],
      })).toThrow('SERIES_TOO_LONG');
      const elapsed = Date.now() - started;
      expect(elapsed).toBeLessThan(1000);
    });
  });
});
