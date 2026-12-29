import { readFileSync } from 'fs';
import { join } from 'path';
import { LEVEL_TIERS } from '@/lib/level/level';
import { LEVEL_GRID } from '@/lib/level/levelGrid';

// Trois listes nomment les huit paliers : `TIERS` (backend, la source), `LEVEL_TIERS`
// (miroir d'affichage déclaré comme tel) et `LEVEL_GRID` (la grille de /niveaux).
//
// ⚠️ Depuis que la mascotte de niveau se choisit PAR LE NOM du palier (`mascotForTier`), un
// renommage d'un seul côté ferait afficher le dessin d'Avancé à côté du mot « Confirmé » —
// **en silence**, sans qu'aucun autre test ne bronche.
//
// ⚠️ Le test LIT le fichier backend, sur le modèle de `scoreFormat.test.ts` et
// `openingHours.test.ts` : c'est la seule façon de garder deux conteneurs d'accord sans les
// faire s'importer l'un l'autre.

function backendTiers(): string[] {
  const src = readFileSync(
    join(__dirname, '..', '..', 'backend', 'src', 'services', 'rating', 'level.ts'),
    'utf8',
  );
  const block = src.match(/export const TIERS = \[([\s\S]*?)\] as const;/);
  if (!block) throw new Error('TIERS introuvable dans backend/src/services/rating/level.ts');
  return Array.from(block[1].matchAll(/'([^']+)'/g)).map((m) => m[1]);
}

describe('les huit paliers ne dérivent pas', () => {
  it('le backend en déclare bien huit', () => {
    expect(backendTiers()).toHaveLength(8);
  });

  it('lib/level/level.ts est aligné sur le backend', () => {
    expect(LEVEL_TIERS.map((t) => t.name)).toEqual(backendTiers());
  });

  it('lib/level/levelGrid.ts est aligné sur le backend', () => {
    expect(LEVEL_GRID.map((r) => r.name)).toEqual(backendTiers());
  });

  it('les niveaux vont de 1 à 8 dans l’ordre', () => {
    expect(LEVEL_TIERS.map((t) => t.level)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(LEVEL_GRID.map((r) => r.level)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});
