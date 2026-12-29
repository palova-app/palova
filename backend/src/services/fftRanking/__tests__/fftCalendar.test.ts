import {
  FFT_PUBLICATION_DATES, firstTuesday, publicationFor, nextMonth, nextFftPublication,
  monthOf, daysSince, monthsBefore,
} from '../fftCalendar';

describe('calendrier FFT', () => {
  it('rend la date du registre, marquée officielle', () => {
    expect(publicationFor('2026-08')).toEqual({ month: '2026-08', date: '2026-08-04', official: true });
  });
  it('préfère le registre à la règle, même quand ils diffèrent', () => {
    expect(publicationFor('2026-10', { '2026-10': '2026-10-13' })).toEqual({ month: '2026-10', date: '2026-10-13', official: true });
  });
  it('estime le 1er mardi pour un mois absent, marqué NON officiel', () => {
    expect(publicationFor('2028-01', {})).toEqual({ month: '2028-01', date: '2028-01-04', official: false });
  });
  it('1er mardi quand le 1er du mois est un mardi', () => {
    expect(firstTuesday('2026-09')).toBe('2026-09-01');
  });
  it('passe de décembre à janvier', () => {
    expect(nextMonth('2026-12')).toBe('2027-01');
    expect(nextFftPublication('2026-12').month).toBe('2027-01');
  });
  it('le registre contient les 12 mois de la saison 2026-2027', () => {
    for (const m of ['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06', '2027-07', '2027-08']) {
      expect(FFT_PUBLICATION_DATES[m]).toBeDefined();
    }
  });
  it('monthOf et daysSince comptent au fuseau de Paris', () => {
    expect(monthOf(new Date('2026-08-31T23:30:00Z'))).toBe('2026-09');
    expect(daysSince('2026-09-01', new Date('2026-09-08T08:00:00Z'))).toBe(7);
    expect(daysSince('2026-09-01', new Date('2026-08-31T08:00:00Z'))).toBe(-1);
  });
  it('monthsBefore recule de N mois', () => {
    expect(monthsBefore('2026-09', 12)).toBe('2025-09');
  });
});
