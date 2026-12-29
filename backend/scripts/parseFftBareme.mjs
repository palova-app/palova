// Lit les barèmes FFT depuis le PDF officiel et les rend en JSON.
// Aucune transcription à la main : c'est là que les erreurs se glissent.
import { execFileSync } from 'node:child_process';

const PDF = process.argv[2];

/** Une page = un `-table` de pdftotext (Xpdf), colonnes alignées en caractères. */
const pageLines = (page) =>
  execFileSync('pdftotext', ['-table', '-f', String(page), '-l', String(page), '-enc', 'UTF-8', PDF, '-'],
    { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
    .split('\n');

/** Position du milieu de chaque occurrence d'un motif dans une ligne. */
const midpoints = (line, re) => {
  const out = [];
  for (const m of line.matchAll(re)) out.push({ text: m[0], mid: m.index + m[0].length / 2 });
  return out;
};

/**
 * Pages 29-32 : sept tranches d'effectif, une ligne par rang.
 * Les valeurs sont CENTRÉES sous leur en-tête : on affecte chaque nombre à la tranche dont
 * le milieu est le plus proche. Découper à l'espace échouerait — une cellule vide ne laisse
 * aucune trace, et la ligne « 4 8 9 9 8 10 » compte six nombres pour sept colonnes.
 */
function parseBracketPage(page) {
  const lines = pageLines(page);
  const headerIdx = lines.findIndex((l) => /\bRang\b/.test(l) && /paires/.test(l));
  if (headerIdx < 0) throw new Error(`page ${page} : en-tête introuvable`);
  const header = lines[headerIdx];

  // « 4 à 8 paires », « 29 à 32 paires, » — on garde les bornes.
  // ⚠️ « paire  s » : l'extraction sépare parfois le pluriel. Exiger « paires » entier
  // faisait perdre une colonne sur le P100 — le garde-fou à 7 l'a attrapé.
  const cols = midpoints(header, /(\d+)\s*à\s*(\d+)\s*paire\s*s?/g).map((c) => {
    const [, lo, hi] = c.text.match(/(\d+)\s*à\s*(\d+)/);
    return { lo: Number(lo), hi: Number(hi), mid: c.mid };
  });
  if (cols.length !== 7) throw new Error(`page ${page} : ${cols.length} tranches, 7 attendues`);

  const rows = new Map();
  for (const line of lines.slice(headerIdx + 1)) {
    const nums = midpoints(line, /\b\d+\b/g);
    if (nums.length === 0) continue;
    // Le premier nombre de la ligne, tout à gauche, est le RANG.
    const rank = Number(nums[0].text);
    if (!Number.isInteger(rank) || rank < 1 || rank > 40) continue;
    if (nums[0].mid > cols[0].mid) continue; // pas une ligne de rang
    const values = new Array(cols.length).fill(null);
    for (const n of nums.slice(1)) {
      let best = 0;
      for (let i = 1; i < cols.length; i++) {
        if (Math.abs(n.mid - cols[i].mid) < Math.abs(n.mid - cols[best].mid)) best = i;
      }
      values[best] = Number(n.text);
    }
    if (!rows.has(rank)) rows.set(rank, values);
  }

  return {
    brackets: cols.map((c, i) => (i === cols.length - 1 ? Infinity : c.hi)),
    rows: [...rows.entries()].sort(([a], [b]) => a - b).map(([rank, points]) => ({ rank, points })),
  };
}

/** Pages 33-34 : deux tables côte à côte, une colonne de valeurs chacune, sans tranche. */
function parseFlatPage(page, headerRe) {
  const lines = pageLines(page);
  const out = new Map();
  for (const line of lines) {
    const head = line.match(headerRe);
    if (head) out.set(head.index, { label: head[0].trim(), mid: head.index + head[0].length / 2, rows: new Map() });
  }
  const cols = [...out.values()];
  for (const line of lines) {
    const nums = midpoints(line, /\b\d+\b/g);
    if (nums.length < 2) continue;
    const rank = Number(nums[0].text);
    if (!Number.isInteger(rank) || rank < 1 || rank > 64) continue;
    for (const n of nums.slice(1)) {
      let best = null;
      for (const c of cols) if (best === null || Math.abs(n.mid - c.mid) < Math.abs(n.mid - best.mid)) best = c;
      // Une valeur trop loin de toute colonne appartient à l'autre table de la page.
      if (best && Math.abs(n.mid - best.mid) < 26 && !best.rows.has(rank)) best.rows.set(rank, Number(n.text));
    }
  }
  return cols.map((c) => ({
    label: c.label,
    rows: [...c.rows.entries()].sort(([a], [b]) => a - b).map(([rank, points]) => ({ rank, points })),
  }));
}

const out = {
  P25: parseBracketPage(29),
  P50: parseBracketPage(30),
  P100: parseBracketPage(31),
  P250: parseBracketPage(32),
  p500_1000: parseFlatPage(33, /P\s*500\s*(Dames|Messieurs)|P\s*1000\s*(Dames|Messieurs)|P500\s*\w+|P1000\s*\w+/g),
  p2000_3000: parseFlatPage(34, /P\s*2000|P\s*3000/g),
};
console.log(JSON.stringify(out, (_, v) => (v === Infinity ? 'INF' : v), 1));
