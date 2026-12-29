import { inflateSync } from 'zlib';
import { fftNormalize, splitFftPlayerName } from './nameKey';

export type FftRow = {
  rank: number; lastName: string; firstName: string; rawName: string;
  nationality: string; league: string; points: number; evolution: string; tournaments: number;
};
export type ParsedFftRanking = {
  sex: 'MALE' | 'FEMALE'; month: string; total: number; exportedAt: string; rows: FftRow[];
};

const MONTHS: Record<string, number> = {
  janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6,
  juillet: 7, aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12,
};

/** Les flux FlateDecode qui contiennent du texte. Le PDF FFT est en latin1. */
function textStreams(buf: Buffer): string[] {
  const s = buf.toString('latin1');
  const out: string[] = [];
  const re = /stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (s.slice(m.index - 3, m.index) === 'end') continue;
    const start = m.index + m[0].length;
    const end = s.indexOf('endstream', start);
    if (end < 0) break;
    try {
      const t = inflateSync(buf.subarray(start, end)).toString('latin1');
      if (/Tj|TJ/.test(t)) out.push(t);
    } catch { /* flux non compressé ou image : ignoré */ }
    re.lastIndex = end + 9;
  }
  return out;
}

/**
 * Le PDF est en WinAnsi, pas en latin1 pur : ses octets 0x80-0x9F portent des signes
 * (l'en-tête écrit « Août 2026 — Hommes » avec un tiret long 0x97, et un nom peut porter « œ »).
 */
const WIN_ANSI: Record<number, string> = {
  0x80: '€', 0x82: '‚', 0x84: '„', 0x85: '…', 0x8a: 'Š', 0x8c: 'Œ', 0x8e: 'Ž',
  0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x96: '–', 0x97: '—',
  0x9a: 'š', 0x9c: 'œ', 0x9e: 'ž', 0x9f: 'Ÿ',
};
const winAnsi = (x: string) => x.replace(/[\u0080-\u009f]/g, (ch) => WIN_ANSI[ch.charCodeAt(0)] ?? ' ');

const unescapePdf = (x: string) => winAnsi(x
  .replace(/\\(\d{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8)))
  .replace(/\\([()\\])/g, '$1'));

function cells(stream: string): string[] {
  return [...stream.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)].map((m) => unescapePdf(m[1]));
}

const INT = /^\d+$/;

/**
 * Lit le PDF du classement officiel FFT (PDF 1.3, une cellule par opérateur `(…) Tj`).
 * Mesuré le 2026-09-29 sur août 2026 : 120 628 lignes lues = total annoncé (hommes).
 */
export function parseFftRankingPdf(buf: Buffer): ParsedFftRanking {
  const streams = textStreams(buf);
  if (streams.length === 0) throw new Error('FFT_PDF_UNREADABLE');

  const head = cells(streams[0]).slice(0, 20).join(' ');
  const flat = fftNormalize(head);
  const monthM = flat.match(/(janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre) (\d{4})\W+(hommes|femmes|dames)/);
  const totalM = head.match(/Total\s*:\s*([\d\s  ]+?)\s*joueu/i);
  const expM = flat.match(/export\w* le (\d{1,2}) (\w+) (\d{4})/);
  if (!monthM || !totalM || !expM || !MONTHS[expM[2]]) throw new Error('FFT_PDF_HEADER_NOT_FOUND');

  const month = `${monthM[2]}-${String(MONTHS[monthM[1]]).padStart(2, '0')}`;
  const exportedAt = `${expM[3]}-${String(MONTHS[expM[2]]).padStart(2, '0')}-${expM[1].padStart(2, '0')}`;
  const total = Number(totalM[1].replace(/\D/g, ''));

  const rows: FftRow[] = [];
  for (const st of streams) {
    const c = cells(st);
    const h = c.indexOf('Tourn...');
    const body = h >= 0 ? c.slice(h + 1) : c;
    for (let k = 0; k + 6 < body.length; ) {
      if (INT.test(body[k]) && INT.test(body[k + 4]) && INT.test(body[k + 6])) {
        const rawName = body[k + 1].trim();
        rows.push({
          rank: Number(body[k]), rawName, ...splitFftPlayerName(rawName),
          nationality: body[k + 2].trim(), league: body[k + 3].trim(),
          points: Number(body[k + 4]), evolution: body[k + 5].trim(), tournaments: Number(body[k + 6]),
        });
        k += 7;
      } else k++;
    }
  }
  return { sex: monthM[3] === 'hommes' ? 'MALE' : 'FEMALE', month, total, exportedAt, rows };
}
