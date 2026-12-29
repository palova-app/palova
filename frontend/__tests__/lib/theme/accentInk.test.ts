import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { ACCENTS, BACKGROUND_TINTS, BackgroundTint, contrastRatio, makeTheme, ThemeMode } from '@/lib/theme/theme';
import { CLUB_ACCENT_HEXES } from '@/lib/theme/clubAccents';

const MODES: ThemeMode[] = ['daylight', 'floodlit'];

describe('accentInk — l’accent du club en texte', () => {
  // Recette du 2026-12-27 : le lime d'origine (#d6ff3f) écrivait des liens invisibles.
  it('tient 4,5:1 sur tous les fonds, pour toute teinte et toute ambiance', () => {
    for (const accent of [...CLUB_ACCENT_HEXES, ...Object.values(ACCENTS), '#ffffff', '#000000']) {
      for (const tint of Object.keys(BACKGROUND_TINTS) as BackgroundTint[]) {
        for (const mode of MODES) {
          const th = makeTheme(mode, { accent, tint });
          for (const bg of [th.bg, th.bgElev, th.surface, th.surface2, th.surfaceHi]) {
            expect(contrastRatio(th.accentInk, bg)).toBeGreaterThanOrEqual(4.5);
          }
        }
      }
    }
  });

  it('laisse intacts l’accent des aplats et un accent déjà lisible', () => {
    expect(makeTheme('daylight', { accent: '#d6ff3f' }).accent).toBe('#d6ff3f');
    expect(makeTheme('floodlit', { accent: '#d6ff3f' }).accentInk).toBe('#d6ff3f');
  });

  it('aucun écran n’écrit de texte ou d’icône en `th.accent`', () => {
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.tsx') ? [join(dir, e.name)] : []);
    // Aplats portés par une propriété nommée `color` (parts de graphe) : autorisés.
    const APLAT = /value:|key:/;
    const fautifs = ['app', 'components'].flatMap((d) => files(join(process.cwd(), d))).flatMap((f) =>
      readFileSync(f, 'utf8').split('\n')
        .filter((l) => (/(?<![\w])color: ?th\.accent\b(?!\w)/.test(l) || /<Icon [^>]*color=\{th\.accent\}/.test(l)) && !APLAT.test(l))
        .map((l) => `${f}: ${l.trim().slice(0, 80)}`));
    expect(fautifs).toEqual([]);
  });
});
