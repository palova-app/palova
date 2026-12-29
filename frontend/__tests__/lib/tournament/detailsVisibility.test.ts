import fs from 'fs';
import path from 'path';
import {
  DEFAULT_DRAW_VISIBILITY, DEFAULT_PAIRS_VISIBILITY, DRAW_VISIBILITY_HINT, DRAW_VISIBILITY_LABEL,
  PAIRS_VISIBILITY_HINT, PAIRS_VISIBILITY_LABEL, VISIBILITY_ORDER,
} from '@/lib/tournament/detailsVisibility';

const src = fs.readFileSync(
  path.join(__dirname, '..', '..', '..', '..', 'backend', 'src', 'services', 'tournamentDraw', 'detailsVisibility.ts'),
  'utf8',
);

describe('alignement avec le registre backend', () => {
  it('porte exactement les mêmes clés que le backend', () => {
    const union = src.match(/export type Visibility =([\s\S]*?);/);
    expect(union).not.toBeNull();
    const backendKeys = [...union![1].matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]).sort();
    expect(backendKeys.length).toBe(4);
    expect([...VISIBILITY_ORDER].sort()).toEqual(backendKeys);
    for (const table of [PAIRS_VISIBILITY_LABEL, DRAW_VISIBILITY_LABEL, PAIRS_VISIBILITY_HINT, DRAW_VISIBILITY_HINT]) {
      expect(Object.keys(table).sort()).toEqual(backendKeys);
    }
  });

  it('les mêmes défauts que le backend (le sélecteur pré-coche ce que le serveur applique)', () => {
    expect(src).toContain(`DEFAULT_PAIRS_VISIBILITY: Visibility = '${DEFAULT_PAIRS_VISIBILITY}'`);
    expect(src).toContain(`DEFAULT_DRAW_VISIBILITY: Visibility = '${DEFAULT_DRAW_VISIBILITY}'`);
  });
});
