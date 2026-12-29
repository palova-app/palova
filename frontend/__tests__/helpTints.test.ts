// react-markdown est en ESM (non transformé par jest) et arrive ici par la chaîne
// HelpBrowser → AccordionItem → Markdown : même mock que les suites voisines.
jest.mock('@/components/ui/Markdown', () => ({ Markdown: () => null }));

import { HELP_TINTS } from '@/components/help/HelpBrowser';
import { BACKGROUND_TINTS, NAV_TINTS, contrastRatio, tintInk } from '@/lib/theme/theme';

/**
 * Garde des teintes de repérage (rubriques d'aide + sections de la barre admin).
 *
 * Même leçon que le seuil `inkOn` de la personnalisation club : une teinte choisie à l'œil
 * peut être jolie et illisible — `lime` (#d6ff3f) tombe à 1,7:1 sur du blanc. Ici la teinte
 * porte un TITRE, pas un aplat : c'est `tintInk` qui doit rendre 4,5:1 dans les deux modes,
 * sur les 4 ambiances de fond.
 */

// Les 4 ambiances, dans les 2 modes : le titre est posé sur `bg` (fond de page) ou `surface`.
const grounds = (mode: 'daylight' | 'floodlit') =>
  Object.values(BACKGROUND_TINTS).flatMap((amb) => [amb[mode].bg, amb[mode].surface]);

const ALL_TINTS = [...HELP_TINTS, ...Object.values(NAV_TINTS)];

describe('teintes de repérage', () => {
  it('les 9 teintes de rubrique sont distinctes — deux rubriques voisines ne portent jamais la même', () => {
    expect(new Set(HELP_TINTS).size).toBe(HELP_TINTS.length);
  });

  it('aucune teinte de rubrique n’est répétée à la suite dans l’ordre du catalogue', () => {
    for (let i = 1; i < HELP_TINTS.length; i++) expect(HELP_TINTS[i]).not.toBe(HELP_TINTS[i - 1]);
  });

  it.each(ALL_TINTS)('%s reste lisible en mode clair (4,5:1 sur les 4 ambiances)', (tint) => {
    const ink = tintInk('daylight', tint);
    for (const ground of grounds('daylight')) expect(contrastRatio(ink, ground)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(ALL_TINTS)('%s reste lisible en mode sombre (4,5:1 sur les 4 ambiances)', (tint) => {
    const ink = tintInk('floodlit', tint);
    for (const ground of grounds('floodlit')) expect(contrastRatio(ink, ground)).toBeGreaterThanOrEqual(4.5);
  });

  it('vérification non-vacante : une teinte trop pâle (lime) échouerait en mode clair', () => {
    const ink = tintInk('daylight', '#d6ff3f');
    expect(contrastRatio(ink, '#ffffff')).toBeLessThan(4.5);
  });
});
