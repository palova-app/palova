import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * Garde de la typographie de la caisse — lit les SOURCES, comme `fontTitleUsage.test.ts`.
 *
 * Ce qu'il empêche de revenir : ~15 tailles à l'écran, 4 graisses, trois écritures des
 * capitales (0,4 / 0,5 / 0.08em), quatre du resserrement des gros nombres (jusqu'à -1), et
 * des montants écrits avec les teintes vives (2,6:1 sur blanc).
 *
 * ⚠️ Ce test attrape une dérive de VALEURS, pas une phrase devenue fausse : il ne dispense
 * pas de regarder la page.
 */

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

const FILES = [
  'app/admin/encaissement/page.tsx',
  'components/admin/caisse/QueueList.tsx',
  'components/admin/caisse/CashRegister.tsx',
  'components/admin/CollectPanel.tsx',
  'components/admin/PaymentsLedger.tsx',
  // Entrées le 2026-09-13 avec la refonte de la Comptabilité : c'était la dernière surface
  // d'argent restée hors de l'échelle (elle écrivait ses montants en ACCENTS.coral, 2,58:1).
  'app/admin/comptabilite/page.tsx',
  'components/admin/comptabilite/AccountingHero.tsx',
  'components/admin/comptabilite/MonthNav.tsx',
  'components/admin/comptabilite/CommitmentsPanels.tsx',
  // La journée de caisse : une surface d'argent de plus, tenue par la même échelle.
  'components/admin/ventes/DayClosePanel.tsx',
];

/** L'échelle : 11 (micro/kicker) · 12,5 · 14 · 17 · 22 · 30, plus le h1 à 34. */
const SCALE = new Set([11, 12.5, 14, 17, 22, 30, 34]);

/**
 * Exemptions : des GLYPHES, dont la taille dimensionne un dessin et non du texte — le ✕ de
 * fermeture d'une modale et le × d'une ligne de paiement. Les lister ici, plutôt que d'élargir
 * l'échelle, garde la règle vraie pour tout le reste.
 */
const GLYPH_SIZES = new Set([16, 18]);
const GLYPH_LINES = /[✕×]|Icon |aria-label="Fermer"/;

describe('typographie de la caisse', () => {
  it.each(FILES)('%s ne pose que des tailles de l’échelle', (file) => {
    const offenders: string[] = [];
    read(file).split('\n').forEach((line, i) => {
      for (const m of line.matchAll(/fontSize: ([0-9.]+)/g)) {
        const size = Number(m[1]);
        if (SCALE.has(size)) continue;
        if (GLYPH_SIZES.has(size) && GLYPH_LINES.test(line)) continue;   // glyphe, pas du texte
        offenders.push(`l.${i + 1} → ${size}px`);
      }
    });
    expect(offenders).toEqual([]);
  });

  it.each(FILES)('%s n’écrit plus l’argent avec les teintes vives', (file) => {
    const src = read(file);
    // ⚠️ `ACCENTS.coral` reste LÉGITIME en aplat/bordure de DANGER (dépassement de plafond,
    // « Facturer l'absence ») : c'est son emploi comme couleur de TEXTE qui est proscrit.
    expect(src).not.toContain('SETTLED_COLOR');
    expect(src).not.toContain('#34b27b');
    expect(src).not.toContain('rgba(52,184,');
    expect(src).not.toMatch(/color: ACCENTS\.coral/);
  });

  it.each(FILES)('%s tient les deux seules valeurs d’interlettrage', (file) => {
    const src = read(file);
    for (const m of src.matchAll(/letterSpacing: (-?[0-9.]+)/g)) expect([m[0], Number(m[1])]).toEqual([m[0], expect.closeTo(m[1].startsWith('-') ? -0.5 : 0.5)]);
    // La forme `'0.08em'` (chaîne) avait sa propre écriture : elle ne doit pas revenir.
    expect(src).not.toMatch(/letterSpacing: '0\.\d+em'/);
  });

  it.each(FILES)('%s n’a plus aucune graisse 800', (file) => {
    expect(read(file)).not.toMatch(/fontWeight: 800/);
  });

  // Les boutons d'aperçu du reçu sont à l'écran (`.no-print`) : ils suivent la police du site.
  // `components/admin/Receipt.tsx` — le document imprimable — garde volontairement Georgia/Arial.
  it.each(['app/admin/encaissement/page.tsx', 'app/admin/caisse/page.tsx', 'app/admin/planning/page.tsx'])(
    '%s ne porte plus de police en dur',
    (file) => { expect(read(file)).not.toContain('Arial'); },
  );

  it('le reçu imprimable, lui, garde sa police de document', () => {
    const src = read('components/admin/Receipt.tsx');
    expect(src).toContain('Georgia');
  });
});
