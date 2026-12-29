import * as fs from 'fs';
import * as path from 'path';
import { CLUB_ACCENT_HEXES } from '../definition';

/**
 * ⚠️ `CLUB_ACCENT_HEXES` est une RECOPIE de `frontend/lib/theme/clubAccents.ts` (le backend
 * n'importe pas de frontend). Ce test lit le fichier frontend et fait échouer la suite dès
 * qu'une teinte est ajoutée, retirée ou modifiée d'un seul côté — même dispositif que
 * `frontend/__tests__/lib/tournament/scoreFormat.test.ts`.
 *
 * En cas d'échec : c'est la RECOPIE qu'on corrige, jamais le catalogue frontend, qui est la
 * source (ses 24 teintes sont générées à contraste WCAG imposé et gardées par leur propre test).
 */
describe('catalogue de teintes club', () => {
  it('est aligné avec frontend/lib/theme/clubAccents.ts', () => {
    const source = fs.readFileSync(
      path.join(__dirname, '../../../../../frontend/lib/theme/clubAccents.ts'),
      'utf8',
    );
    const hexes = [...source.matchAll(/hex:\s*'(#[0-9a-f]{6})'/gi)].map((m) => m[1].toLowerCase());
    expect(hexes).toHaveLength(24);
    expect(CLUB_ACCENT_HEXES).toEqual(hexes);
  });
});
