import fs from 'fs';
import path from 'path';

const ROOT = path.join(__dirname, '..');

/** Tous les .ts/.tsx sous components/, app/ et lib/. */
function sources(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.next') continue;
      sources(full, out);
    } else if (entry.name.endsWith('.tsx') || entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

const files = [
  ...sources(path.join(ROOT, 'components')),
  ...sources(path.join(ROOT, 'app')),
  ...sources(path.join(ROOT, 'lib')),
];

const rel = (f: string) => path.relative(ROOT, f).replace(/\\/g, '/');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

/** Les TROIS modales de création du back-office, qui doivent parler la même langue. */
const CREATION_MODALS = [
  'components/admin/planning/CreateEventModal.tsx',
  'app/admin/tournaments/page.tsx',
  'app/admin/events/page.tsx',
];

/**
 * Garde de source (idiome `fontTitleUsage`) : le vocabulaire des modales de création est écrit
 * UNE fois. Il en existait cinq dialectes dans le seul panneau du planning, et les deux modales
 * d'épreuve en ajoutaient deux de plus avec leurs `label`/`input`/`btn`/`ghost` locaux.
 *
 * ⚠️ Ces tests ne regardent QUE la source : ils attrapent un dialecte qui repousse, pas une
 * phrase devenue fausse. Toute modale de création neuve doit entrer dans `CREATION_MODALS`.
 */
describe('le vocabulaire des modales de création admin', () => {
  it('un seul fichier définit FormSection, un seul définit FormHero', () => {
    const section = files.filter((f) => /export function FormSection\b/.test(fs.readFileSync(f, 'utf8')));
    expect(section.map(rel)).toEqual(['components/admin/FormSection.tsx']);
    const hero = files.filter((f) => /export function FormHero\b/.test(fs.readFileSync(f, 'utf8')));
    expect(hero.map(rel)).toEqual(['components/admin/FormHero.tsx']);
  });

  it('un seul fichier définit le vocabulaire de champ', () => {
    const definers = files.filter((f) => /export function fieldStyle\b/.test(fs.readFileSync(f, 'utf8')));
    expect(definers.map(rel)).toEqual(['lib/theme/adminFormStyles.ts']);
  });

  it('les trois modales de création montent le vocabulaire partagé', () => {
    for (const page of CREATION_MODALS) {
      const src = read(page);
      expect(src).toContain("from '@/lib/theme/adminFormStyles'");
      expect(src).toContain("from '@/components/admin/FormSection'");
    }
  });

  it('aucune modale de création ne refabrique un libellé ou un champ à elle', () => {
    for (const page of CREATION_MODALS) {
      const src = read(page);
      // Les ex-constantes locales, chacune un dialecte de plus.
      expect(src).not.toMatch(/^\s*const label = \{/m);
      expect(src).not.toMatch(/^\s*const input = \{/m);
    }
  });

  it('aucune modale de création ne garde de case à cocher native', () => {
    for (const page of CREATION_MODALS) {
      expect(read(page)).not.toMatch(/type="checkbox"/);
    }
  });

  it('un seul sélecteur de format de score, et aucune liste déroulante de codes', () => {
    const definers = files.filter((f) => /export function ScoreFormatPicker\b/.test(fs.readFileSync(f, 'utf8')));
    expect(definers.map(rel)).toEqual(['components/tournament/ScoreFormatPicker.tsx']);
    // ⚠️ Les dix codes à plat dans un <select> : la forme écartée. Seul le registre et le
    // sélecteur ont le droit de connaître l'ordre des codes.
    const listers = files.filter((f) => /SCORE_FORMAT_ORDER/.test(fs.readFileSync(f, 'utf8')));
    expect(listers.map(rel)).toEqual(['lib/tournament/scoreFormat.ts']);
  });
});
