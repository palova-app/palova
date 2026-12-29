/**
 * Repli manuel : convertit les PDF du classement FFT en un CSV importable depuis
 * /superadmin/classement-fft. Même lecteur que le chargement automatique.
 *   npx ts-node scripts/fftRankingPdfToCsv.ts <H.pdf> <F.pdf> <sortie.csv>
 */
import fs from 'fs';
import { parseFftRankingPdf } from '../src/services/fftRanking/pdfRanking';
import { csvFr } from '../src/utils/csvFr';

const args = process.argv.slice(2);
if (args.length < 2) {
  console.error('Usage : ts-node scripts/fftRankingPdfToCsv.ts <pdf…> <sortie.csv>');
  process.exit(1);
}
const out = args.pop()!;
const rows: string[][] = [];
for (const file of args) {
  const p = parseFftRankingPdf(fs.readFileSync(file));
  if (p.rows.length !== p.total) {
    console.error(`${file} : ${p.rows.length} lignes lues pour ${p.total} annoncées — rien n'est écrit.`);
    process.exit(1);
  }
  console.log(`${file} : ${p.sex} ${p.month}, ${p.total} joueurs, exporté le ${p.exportedAt}`);
  for (const r of p.rows) {
    rows.push([p.sex === 'MALE' ? 'H' : 'F', String(r.rank), r.lastName, r.firstName, r.nationality, r.league,
      String(r.points), r.evolution, String(r.tournaments), p.exportedAt]);
  }
}
fs.writeFileSync(out, csvFr(['sexe', 'rang', 'nom', 'prenom', 'nationalite', 'ligue', 'points', 'evolution', 'tournois', 'exporte_le'], rows));
console.log(`${rows.length} lignes écrites dans ${out}`);
