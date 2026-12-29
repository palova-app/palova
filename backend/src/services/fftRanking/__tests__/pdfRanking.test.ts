import { deflateSync } from 'zlib';
import { parseFftRankingPdf } from '../pdfRanking';

/** Un PDF minimal : chaque page est un flux FlateDecode d'opérateurs `(…) Tj`. */
function fakePdf(pages: string[][]): Buffer {
  const parts: Buffer[] = [Buffer.from('%PDF-1.3\n', 'latin1')];
  pages.forEach((cells, i) => {
    const content = 'BT ' + cells.map((c) => `(${c.replace(/([()\\])/g, '\\$1')}) Tj`).join(' ') + ' ET';
    parts.push(Buffer.from(`${i + 1} 0 obj\n<< /Filter /FlateDecode >>\nstream\n`, 'latin1'));
    parts.push(deflateSync(Buffer.from(content, 'latin1')));
    parts.push(Buffer.from('\nendstream\nendobj\n', 'latin1'));
  });
  return Buffer.concat(parts);
}

const HEAD = ['CLASSEMENT OFFICIEL FFT', 'Août 2026  Hommes', 'Total : 3 joueurs  -  Exporte le 07 août 2026',
  '(A) Joueur avec classement assimile', '#', 'Joueur', 'Nat.', 'Ligue', 'Points', 'Evol.', 'Tourn...'];

describe('parseFftRankingPdf', () => {
  it("lit l'en-tête et les lignes de plusieurs pages", () => {
    const pdf = fakePdf([
      [...HEAD, '1', 'DUPUIS MARTINEZ Inigo', 'ESP', 'OCCITANIE', '945', '=', '1',
                '2', 'DUPONT Paul', 'FRA', 'PROVENCE ALPES CO...', '120', '+3', '4'],
      [...HEAD, '3', 'Joueur anonyme', '-', 'OCCITANIE', '1', '-2', '1'],
    ]);
    const r = parseFftRankingPdf(pdf);
    expect(r).toMatchObject({ sex: 'MALE', month: '2026-08', total: 3, exportedAt: '2026-08-07' });
    expect(r.rows).toHaveLength(3);
    expect(r.rows[0]).toEqual({ rank: 1, lastName: 'DUPUIS MARTINEZ', firstName: 'Inigo', rawName: 'DUPUIS MARTINEZ Inigo',
      nationality: 'ESP', league: 'OCCITANIE', points: 945, evolution: '=', tournaments: 1 });
    expect(r.rows[2].rawName).toBe('Joueur anonyme');
  });

  it('lit l’en-tête réel « Août 2026 — Hommes » (tiret long WinAnsi 0x97) et un « œ » dans un nom', () => {
    const head = HEAD.map((c) => c.replace('Août 2026  Hommes', 'Août 2026 \x97 Hommes'));
    const r = parseFftRankingPdf(fakePdf([[...head, '1', 'C\x8cUR Paul', 'FRA', 'OCCITANIE', '0', '=', '0']]));
    expect(r).toMatchObject({ sex: 'MALE', month: '2026-08' });
    expect(r.rows[0].lastName).toBe('CŒUR');
  });

  it('reconnaît le classement féminin', () => {
    const head = HEAD.map((c) => c.replace('Hommes', 'Femmes'));
    const r = parseFftRankingPdf(fakePdf([[...head, '1', 'COLOMBIER Alice', 'FRA', 'OCCITANIE', '0', '=', '0']]));
    expect(r.sex).toBe('FEMALE');
  });

  it('lit un total à séparateur de milliers insécable', () => {
    const head = HEAD.map((c) => c.replace('Total : 3', 'Total : 120 628'));
    expect(parseFftRankingPdf(fakePdf([head])).total).toBe(120628);
  });

  it('échoue sur un fichier sans en-tête reconnaissable', () => {
    expect(() => parseFftRankingPdf(fakePdf([['bonjour']]))).toThrow('FFT_PDF_HEADER_NOT_FOUND');
    expect(() => parseFftRankingPdf(Buffer.from('pas un pdf'))).toThrow('FFT_PDF_UNREADABLE');
  });
});
