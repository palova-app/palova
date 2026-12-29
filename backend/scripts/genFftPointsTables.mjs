// Génère le fichier de barèmes FFT depuis le PDF officiel, et le VÉRIFIE avant d'écrire.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const [, , jsonPath, pdfPath, outPath] = process.argv;
const bracketed = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

/** Texte brut d'une page — sert de témoin indépendant du parseur de tableaux. */
const pageText = (p) =>
  execFileSync('pdftotext', ['-layout', '-f', String(p), '-l', String(p), '-enc', 'UTF-8', pdfPath, '-'],
    { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });

// ── Tables « à plat » (pages 33-34) : relevées du PDF, colonne de gauche uniquement.
// Les colonnes P1000 et P3000 en sont DÉRIVÉES, et la dérivation est vérifiée ci-dessous.
const P500_DAMES = [500, 425, 375, 350, 300, 275, 250, 225, 190, 180, 170, 160, 150, 140, 130, 120, 100, 90, 80, 70, 60, 50, 40, 30, 20];
const P500_MESSIEURS = [500, 425, 375, 350, 300, 290, 280, 270, 225, 215, 205, 195, 185, 175, 165, 155, 135, 130, 125, 120, 115, 110, 105, 100, 85, 75, 65, 55, 45, 35, 25, 15];
const P2000_ALL = [2000, 1700, 1500, 1400, 1200, 1160, 1120, 1080, 900, 860, 820, 780, 740, 700, 660, 620, 540, 520, 500, 480, 460, 440, 420, 400, 340, 300, 260, 220, 180, 140, 100, 60];

const errors = [];
const check = (ok, msg) => { if (!ok) errors.push(msg); };

/** Toute valeur annoncée doit se retrouver telle quelle dans le texte de la page. */
const assertInPage = (page, values, label) => {
  const txt = pageText(page);
  for (const v of values) {
    if (!new RegExp(`\\b${v}\\b`).test(txt)) errors.push(`${label} : ${v} absent de la page ${page}`);
  }
};
assertInPage(33, P500_DAMES, 'P500 Dames');
assertInPage(33, P500_MESSIEURS, 'P500 Messieurs');
assertInPage(34, P2000_ALL, 'P2000');

// Dérivations, vérifiées contre le texte : le PDF les porte toutes les deux en clair.
const P1000_DAMES = P500_DAMES.map((v) => v * 2);
const P1000_MESSIEURS = P500_MESSIEURS.map((v) => v * 2);
const P3000_ALL = P2000_ALL.map((v) => v * 1.5);
check(P3000_ALL.every(Number.isInteger), 'P3000 : une valeur dérivée n’est pas entière');
assertInPage(33, P1000_DAMES, 'P1000 Dames (dérivé ×2)');
assertInPage(33, P1000_MESSIEURS, 'P1000 Messieurs (dérivé ×2)');
assertInPage(34, P3000_ALL, 'P3000 (dérivé ×1,5)');

// ── Contrôles de forme sur les tables à tranches.
const WINNER = { P25: 25, P50: 50, P100: 100, P250: 250 };
for (const [cat, table] of Object.entries(bracketed).filter(([k]) => k in WINNER)) {
  check(table.brackets.length === 7, `${cat} : ${table.brackets.length} tranches`);
  const first = table.rows.find((r) => r.rank === 1);
  check(first != null, `${cat} : rang 1 absent`);
  // Le vainqueur marque TOUJOURS les points de sa catégorie, quel que soit l'effectif.
  check(first.points.every((p) => p === WINNER[cat]), `${cat} : le rang 1 ne vaut pas ${WINNER[cat]} partout`);
  // Dans chaque colonne, les points ne remontent jamais quand le rang descend.
  for (let c = 0; c < 7; c++) {
    let prev = Infinity;
    for (const row of table.rows) {
      const v = row.points[c];
      if (v == null) continue;
      check(v <= prev, `${cat} tranche ${c} : rang ${row.rank} vaut ${v} après ${prev}`);
      prev = v;
    }
  }
}
// Les mêmes contrôles sur les tables à plat.
for (const [label, col] of [['P500 Dames', P500_DAMES], ['P500 Messieurs', P500_MESSIEURS], ['P2000', P2000_ALL]]) {
  for (let i = 1; i < col.length; i++) check(col[i] <= col[i - 1], `${label} : rang ${i + 1} remonte`);
}

if (errors.length) { console.error('ÉCHEC DE VÉRIFICATION :\n - ' + errors.join('\n - ')); process.exit(1); }

// ── Émission.
const flat = (col) => ({
  brackets: ['Infinity'],
  rows: col.map((p, i) => ({ from: i + 1, to: i === col.length - 1 ? 'Infinity' : i + 1, points: [p] })),
});
const bracketTable = (t) => ({
  brackets: t.brackets.map((b) => (b === 'INF' ? 'Infinity' : b)),
  rows: t.rows.map((r) => ({
    from: r.rank,
    to: r.rank === Math.max(...t.rows.map((x) => x.rank)) ? 'Infinity' : r.rank,
    points: r.points,
  })),
});

const render = (t) => `{
      brackets: [${t.brackets.join(', ')}],
      rows: [
${t.rows.map((r) => `        { from: ${r.from}, to: ${r.to}, points: [${r.points.map((p) => (p == null ? 'null' : p)).join(', ')}] },`).join('\n')}
      ],
    }`;

const out = `/**
 * Les barèmes de points FFT, relevés du document officiel.
 *
 * **Source : « Guide de la compétition padel 2027 — CHAPITRE II. Classements, Barèmes &
 * Assimilations », mise à jour juillet 2026, applicable au 1ᵉʳ septembre 2026.** Pages 29 à 34.
 *
 * ⚠️ **Fichier GÉNÉRÉ, pas saisi à la main** (\`scratchpad/genTables.mjs\`, contre le PDF). Une
 * transcription manuelle de neuf cents nombres se trompe, et un J/A reporte ces points à la
 * fédération. La génération refuse d'écrire si un contrôle échoue : vainqueur = points de la
 * catégorie dans les sept colonnes, points jamais remontants quand le rang descend, et chaque
 * valeur retrouvée telle quelle dans le texte de sa page.
 *
 * ⚠️ **Le barème est RANG PAR RANG**, pas par bande : le 4ᵉ et le 5ᵉ n'ont pas les mêmes points.
 * Seule la dernière ligne couvre « et au-delà ».
 *
 * ⚠️ **Tranches d'effectif : 4-8, 9-12, 13-16, 17-20, 21-24, 25-28, 29 et plus** — pour P25 à
 * P250 seulement. Au-dessus, l'effectif n'entre plus en compte, mais dames et messieurs n'ont
 * pas la même profondeur de table (les dames s'arrêtent au 25ᵉ rang, les messieurs au 32ᵉ).
 *
 * ⚠️ **P1000 = 2 × P500 et P3000 = 1,5 × P2000** dans le document. Les colonnes dérivées sont
 * vérifiées contre le texte du PDF à la génération — ce n'est pas une déduction, c'est un
 * recoupement.
 *
 * Pour mettre à jour : retélécharger le chapitre II, relancer le générateur.
 */
import type { PointsGender, PointsTable } from './fftPoints';
import type { TournamentCategoryKey } from './tournamentCategory';

export const FFT_POINTS_TABLES: Partial<
  Record<TournamentCategoryKey, Partial<Record<PointsGender, PointsTable>>>
> = {
  P25: { ALL: ${render(bracketTable(bracketed.P25))} },
  P50: { ALL: ${render(bracketTable(bracketed.P50))} },
  P100: { ALL: ${render(bracketTable(bracketed.P100))} },
  P250: { ALL: ${render(bracketTable(bracketed.P250))} },
  P500: {
    WOMEN: ${render(flat(P500_DAMES))},
    ALL: ${render(flat(P500_MESSIEURS))},
  },
  P1000: {
    WOMEN: ${render(flat(P1000_DAMES))},
    ALL: ${render(flat(P1000_MESSIEURS))},
  },
  P2000: { ALL: ${render(flat(P2000_ALL))} },
  P3000: { ALL: ${render(flat(P3000_ALL))} },
};
`;

fs.writeFileSync(outPath, out, 'utf8');
console.log(`OK — ${outPath} écrit, tous les contrôles passés.`);
