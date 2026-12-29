import type { FftCsvRow } from '../api';
import { splitCsvLine, guessSeparator, normHeader } from '../admin/membersImport';

export type ParsedFftCsv =
  | { MALE: FftCsvRow[]; FEMALE: FftCsvRow[]; exportedAt: string | null }
  | { error: 'COLUMNS' | 'EMPTY' }
  | { error: 'ROW'; line: number };

const COLS = ['sexe', 'rang', 'nom', 'prenom', 'nationalite', 'ligue', 'points', 'evolution', 'tournois', 'exporte le'] as const;
/** csvFr (backend) préfixe d'une apostrophe les cellules commençant par = + - @ : on la retire. */
const unFormula = (s: string) => (/^'[=+\-@]/.test(s) ? s.slice(1) : s);
const INT = /^\d+$/;

/**
 * Lit le CSV produit par backend/scripts/fftRankingPdfToCsv.ts (repli manuel).
 * ⚠️ Mécanique CSV PARTAGÉE avec l'import des adhérents : deux découpeurs n'accepteraient
 * plus les mêmes fichiers.
 */
export function parseFftCsv(text: string): ParsedFftCsv {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  if (!lines[0]?.trim()) return { error: 'EMPTY' };
  const sep = guessSeparator(lines[0]);
  const header = splitCsvLine(lines[0], sep).map(normHeader);
  const idx = Object.fromEntries(COLS.map((c) => [c, header.indexOf(c)])) as Record<(typeof COLS)[number], number>;
  if (COLS.slice(0, 9).some((c) => idx[c] < 0)) return { error: 'COLUMNS' };

  const out = { MALE: [] as FftCsvRow[], FEMALE: [] as FftCsvRow[], exportedAt: null as string | null };
  for (let i = 1; i < lines.length; i++) {
    // Lignes vides SAUTÉES, jamais filtrées : la numérotation reste celle du tableur.
    if (!lines[i].trim()) continue;
    const c = splitCsvLine(lines[i], sep).map(unFormula);
    const sex = c[idx.sexe] === 'H' ? 'MALE' : c[idx.sexe] === 'F' ? 'FEMALE' : null;
    const nums = [c[idx.rang], c[idx.points], c[idx.tournois]];
    if (!sex || !nums.every((n) => INT.test(n ?? ''))) return { error: 'ROW', line: i + 1 };
    const lastName = c[idx.nom] ?? '';
    const firstName = c[idx.prenom] ?? '';
    out[sex].push({
      rank: Number(c[idx.rang]), lastName, firstName, rawName: `${lastName} ${firstName}`.trim(),
      nationality: c[idx.nationalite] ?? '', league: c[idx.ligue] ?? '',
      points: Number(c[idx.points]), evolution: c[idx.evolution] ?? '', tournaments: Number(c[idx.tournois]),
    });
    if (!out.exportedAt && idx['exporte le'] >= 0 && c[idx['exporte le']]) out.exportedAt = c[idx['exporte le']];
  }
  return out;
}
