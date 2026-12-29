import type { ParsedFftRanking } from './pdfRanking';

/**
 * Bornes du nombre de joueurs d'un mois à l'autre. Elles n'attrapent que le MAUVAIS fichier
 * (un autre classement, une page tronquée côté source) : une lecture tronquée est déjà
 * refusée par le total annoncé. ⚠️ Mesuré à la rentrée 2026 : +22 % d'hommes et +41 % de
 * femmes entre août et septembre (nouvelle saison) — un seuil de 20 % refusait un fichier juste.
 */
export const FFT_MIN_COUNT_RATIO = 0.5;
export const FFT_MAX_COUNT_RATIO = 2;

export type FftRejection =
  | 'SEX_MISMATCH' | 'MONTH_MISMATCH' | 'TOTAL_MISMATCH' | 'EXPORT_DATE_MISMATCH' | 'COUNT_VARIATION';

/** `null` = importable. Ordre : le plus explicite d'abord. */
export function rankingRejection(
  p: ParsedFftRanking,
  expected: { month: string; sex: 'MALE' | 'FEMALE'; previousTotal: number | null },
): FftRejection | null {
  if (p.sex !== expected.sex) return 'SEX_MISMATCH';
  if (p.month !== expected.month) return 'MONTH_MISMATCH';
  if (p.rows.length !== p.total) return 'TOTAL_MISMATCH';
  if (p.exportedAt.slice(0, 7) !== expected.month) return 'EXPORT_DATE_MISMATCH';
  const prev = expected.previousTotal;
  if (prev && (p.total < prev * FFT_MIN_COUNT_RATIO || p.total > prev * FFT_MAX_COUNT_RATIO)) return 'COUNT_VARIATION';
  return null;
}
