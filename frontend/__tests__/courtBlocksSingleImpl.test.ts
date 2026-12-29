import fs from 'fs';
import path from 'path';

const ROOT = path.join(__dirname, '..');

/** Tous les .tsx sous components/ et app/. */
function sources(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.next') continue;
      sources(full, out);
    } else if (entry.name.endsWith('.tsx')) out.push(full);
  }
  return out;
}

const files = [
  ...sources(path.join(ROOT, 'components')),
  ...sources(path.join(ROOT, 'app')),
];

describe('les terrains bloqués n ont qu UNE implémentation', () => {
  it('un seul fichier définit CourtBlocksField', () => {
    const definers = files.filter((f) => /export function CourtBlocksField\b/.test(fs.readFileSync(f, 'utf8')));
    expect(definers.map((f) => path.relative(ROOT, f).replace(/\\/g, '/')))
      .toEqual(['components/admin/agenda/CourtBlocksField.tsx']);
  });

  it('un seul fichier définit CourtBlocksConflicts', () => {
    const definers = files.filter((f) => /export function CourtBlocksConflicts\b/.test(fs.readFileSync(f, 'utf8')));
    expect(definers.map((f) => path.relative(ROOT, f).replace(/\\/g, '/')))
      .toEqual(['components/admin/agenda/CourtBlocksConflicts.tsx']);
  });

  it('les deux pages d épreuve IMPORTENT la section, elles ne la redessinent pas', () => {
    for (const page of ['app/admin/tournaments/page.tsx', 'app/admin/events/page.tsx']) {
      const src = fs.readFileSync(path.join(ROOT, page), 'utf8');
      expect(src).toContain("from '@/components/admin/agenda/CourtBlocksField'");
      // Aucune page ne compose sa propre rangée de puces de terrain.
      expect(src).not.toMatch(/<Pill[^>]*label=\{r\.name\}/);
    }
  });

  // ⚠️ La rangée de puces est partagée depuis que la modale du planning est multi-terrains :
  // c'est le même geste (« quels terrains »), donc le même dessin et le même ordre stable.
  it('un seul fichier définit CourtPills', () => {
    const definers = files.filter((f) => /export function CourtPills\b/.test(fs.readFileSync(f, 'utf8')));
    expect(definers.map((f) => path.relative(ROOT, f).replace(/\\/g, '/')))
      .toEqual(['components/admin/agenda/CourtPills.tsx']);
  });

  it('ni la section d épreuve ni la modale du planning ne redessinent les puces', () => {
    for (const host of [
      'components/admin/agenda/CourtBlocksField.tsx',
      'components/admin/planning/CreateEventModal.tsx',
    ]) {
      const src = fs.readFileSync(path.join(ROOT, host), 'utf8');
      expect(src).toContain('CourtPills');
      expect(src).not.toMatch(/<Pill[^>]*label=\{r\.name\}/);
    }
  });

  it('le récap ne se calcule qu à un endroit', () => {
    const users = files.filter((f) => /blocksSummary\(/.test(fs.readFileSync(f, 'utf8')));
    expect(users.map((f) => path.relative(ROOT, f).replace(/\\/g, '/')))
      .toEqual(['components/admin/agenda/CourtBlocksField.tsx']);
  });
});
