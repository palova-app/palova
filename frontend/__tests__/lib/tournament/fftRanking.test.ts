import { fftRankSentence, fftMonthLabel, fftDateLabel, fftFreshnessLabel, isFftStale, fftEvolutionLabel, fftRankLabel, FFT_STALE_AFTER_DAYS } from '../../../lib/tournament/fftRanking';

const meta = { month: '2026-08', publishedAt: '2026-08-04', publishedOfficial: true, exportedAt: '2026-08-07' };

describe('libellés du classement FFT', () => {
  it('nomme le mois', () => { expect(fftMonthLabel('2026-08')).toBe('août 2026'); });
  it('écrit une date courte', () => {
    expect(fftDateLabel('2026-09-01')).toBe('1er sept.');
    expect(fftDateLabel('2026-08-04')).toBe('4 août');
  });
  it('annonce la publication officielle', () => {
    expect(fftFreshnessLabel(meta, new Date('2026-08-20'))).toBe('Classement d’août 2026 · publié le 4 août');
    expect(fftFreshnessLabel({ ...meta, month: '2026-09' }, new Date('2026-08-20'))).toMatch(/^Classement de septembre 2026/);
  });
  it("n'invente jamais une date de publication estimée", () => {
    expect(fftFreshnessLabel({ ...meta, publishedOfficial: false }, new Date('2026-08-20')))
      .toBe('Classement d’août 2026 · fichier du 7 août');
  });
  it(`dit « ancien » au-delà de ${FFT_STALE_AFTER_DAYS} jours`, () => {
    expect(isFftStale(meta, new Date('2026-10-05'))).toBe(true);
    expect(fftFreshnessLabel(meta, new Date('2026-10-05'))).toMatch(/· ancien$/);
    expect(isFftStale(meta, new Date('2026-09-20'))).toBe(false);
  });
  it("traduit l'évolution", () => {
    expect(fftEvolutionLabel('=')).toBe('stable');
    expect(fftEvolutionLabel('+12')).toBe('↑ 12 places');
    expect(fftEvolutionLabel('-1')).toBe('↓ 1 place');
    expect(fftEvolutionLabel('NEW')).toBe('');
  });
  it('écrit le rang', () => {
    expect(fftRankLabel(1)).toBe('1er');
    expect(fftRankLabel(40)).toBe('40e');
    expect(fftRankSentence(40)).toBe('40e au classement FFT');
  });
});
