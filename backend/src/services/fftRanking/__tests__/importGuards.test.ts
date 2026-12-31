import { rankingRejection, FFT_MIN_COUNT_RATIO, FFT_MAX_COUNT_RATIO } from '../importGuards';
import type { ParsedFftRanking } from '../pdfRanking';

const row = { rank: 1, lastName: 'A', firstName: 'B', rawName: 'A B', nationality: 'FRA', league: 'X', points: 1, evolution: '=', tournaments: 1 };
const parsed = (over: Partial<ParsedFftRanking> = {}): ParsedFftRanking =>
  ({ sex: 'MALE', month: '2026-09', total: 2, exportedAt: '2026-09-04', rows: [row, row], ...over });
const expected0 = { month: '2026-09', sex: 'MALE' as const, previousTotal: null };

describe('rankingRejection', () => {
  it('accepte un fichier conforme', () => {
    expect(rankingRejection(parsed(), expected0)).toBeNull();
  });
  it('refuse le mauvais sexe, le mauvais mois, un total faux', () => {
    expect(rankingRejection(parsed({ sex: 'FEMALE' }), expected0)).toBe('SEX_MISMATCH');
    expect(rankingRejection(parsed({ month: '2026-08' }), expected0)).toBe('MONTH_MISMATCH');
    expect(rankingRejection(parsed({ total: 3 }), expected0)).toBe('TOTAL_MISMATCH');
  });
  it("refuse une date d'export d'un autre mois (vieux fichier resservi)", () => {
    expect(rankingRejection(parsed({ exportedAt: '2026-08-07' }), expected0)).toBe('EXPORT_DATE_MISMATCH');
  });
  it('accepte un export fait le jour de la publication suivante, pas après', () => {
    const nov = { month: '2026-11', sex: 'MALE' as const, previousTotal: null };
    expect(rankingRejection(parsed({ month: '2026-11', exportedAt: '2026-12-01' }), nov)).toBeNull();
    expect(rankingRejection(parsed({ month: '2026-11', exportedAt: '2026-12-02' }), nov)).toBe('EXPORT_DATE_MISMATCH');
  });
  it('accepte la croissance réelle de la rentrée 2026 (+41 %)', () => {
    const big = (total: number) => parsed({ total, rows: Array(total).fill(row) });
    expect(rankingRejection(big(21860), { ...expected0, previousTotal: 15466 })).toBeNull();
  });
  it(`refuse une chute sous ${FFT_MIN_COUNT_RATIO * 100} % ou un nombre plus que ×${FFT_MAX_COUNT_RATIO}`, () => {
    expect(rankingRejection(parsed(), { ...expected0, previousTotal: 5 })).toBe('COUNT_VARIATION');
    expect(rankingRejection(parsed(), { ...expected0, previousTotal: 1 })).toBeNull();
    expect(rankingRejection(parsed({ total: 2 }), { ...expected0, previousTotal: 0.9 })).toBe('COUNT_VARIATION');
  });
});
