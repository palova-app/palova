import fs from 'fs';
import path from 'path';

/**
 * **Garde de source de la page joueur d'un tournoi** (refonte du 2026-09-23).
 * Les règles de la section — pas de capitales tracées, pas de fond blanc, pas de brume de
 * l'agenda — se relisent ici dans le texte, là où un test de rendu ne les verrait pas.
 */
const DIR = path.join(__dirname, '..', 'components', 'tournament', 'player');
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.tsx'));
const src = (f: string) => fs.readFileSync(path.join(DIR, f), 'utf8');
const WHITE_BG = /background:\s*['"](#fff|#ffffff|white)['"]/i;

describe('page joueur — garde de source', () => {
  it('le dossier porte la coquille, le verre et les quatre onglets', () => {
    expect(files).toEqual(expect.arrayContaining(
      ['PlayerPage.tsx', 'Glass.tsx', 'HomeTab.tsx', 'PairsTab.tsx', 'DrawTab.tsx', 'RankingTab.tsx'],
    ));
  });

  it.each(files)('%s : aucun kicker ni capitales tracées', (f) => {
    expect(src(f)).not.toMatch(/\bkicker\(/);
    expect(src(f)).not.toMatch(/textTransform:\s*['"]uppercase['"]/);
  });

  it.each(files)('%s : aucun fond blanc', (f) => {
    expect(src(f)).not.toMatch(WHITE_BG);
  });

  it.each(files)('%s : jamais la brume de l’agenda', (f) => {
    expect(src(f)).not.toMatch(/HERO_GRADIENT/);
  });

  it('garde non-vacante : le motif attrape bien un fond blanc', () => {
    expect("background: '#fff'").toMatch(WHITE_BG);
    expect('background: "white"').toMatch(WHITE_BG);
  });
});
