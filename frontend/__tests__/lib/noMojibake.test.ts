import fs from 'fs';
import path from 'path';

// Garde : du texte UTF-8 relu en Windows-1252 (« Â· », « TerminÃ© », « â€” ») s'est retrouvé à
// l'écran — « VOTRE AGENDA Â· TOUS CLUBS » sur l'accueil (vu le 2026-12-02). On refuse ces
// séquences dans le code de l'appli.
const ROOTS = ['app', 'components', 'lib'];
const MOJIBAKE = /Ã[\u0080-¿]|Â[ -¿]|â€|âš/;

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : files(p);
    return /\.(ts|tsx|css)$/.test(e.name) ? [p] : [];
  });
}

describe('aucun caractère cassé (mojibake) dans le code de l’appli', () => {
  it.each(ROOTS)('%s/', (root) => {
    const bad = files(path.join(__dirname, '../..', root))
      .filter((f) => MOJIBAKE.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.relative(path.join(__dirname, '../..'), f));
    expect(bad).toEqual([]);
  });
});
