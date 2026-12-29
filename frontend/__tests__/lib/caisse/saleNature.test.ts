import fs from 'fs';
import path from 'path';
import { SALE_NATURES, saleNatureLabel, saleNatureTint } from '../../../lib/caisse/saleNature';

/**
 * ⚠️ La nature d'une vente est décidée par le SERVEUR ; ce fichier n'en porte que les mots.
 * Les deux listes doivent nommer exactement les mêmes natures — sinon une colonne du graphe
 * « d'où vient l'argent » s'affiche sous sa clé technique, ou disparaît sans que la somme
 * bouge, ce qui est pire.
 *
 * Le test LIT le fichier backend, comme `scoreFormat.test.ts`, `paymentMethods.test.ts` et
 * `dueCentsMirror.test.ts` : une nature ajoutée d'un seul côté fait échouer la suite.
 */
describe('alignement avec le registre backend', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', '..', '..', '..', 'backend', 'src', 'services', 'caisse', 'saleNature.ts'),
    'utf8',
  );

  it('SALE_NATURES est la recopie exacte de celle du backend', () => {
    const m = src.match(/export const SALE_NATURES = \[([^\]]+)\]/);
    expect(m).not.toBeNull();
    const backend = m![1]
      .split(',')
      .map((s) => s.trim().replace(/^'|'$/g, ''))
      .filter(Boolean);
    expect([...SALE_NATURES].sort()).toEqual([...backend].sort());
  });

  it('chaque nature du backend a un libellé français, jamais sa clé technique', () => {
    for (const nature of SALE_NATURES) {
      const label = saleNatureLabel(nature);
      expect(label).not.toBe(nature);
      expect(label.length).toBeGreaterThan(2);
    }
  });
});

describe('libellés et teintes', () => {
  it('une clé inconnue se rend telle quelle plutôt que de disparaître', () => {
    expect(saleNatureLabel('LICORNE')).toBe('LICORNE');
  });

  it('une clé inconnue retombe sur la teinte de repli fournie', () => {
    expect(saleNatureTint('LICORNE', '#123456')).toBe('#123456');
    expect(saleNatureTint('COURT', '#123456')).not.toBe('#123456');
  });

  // Deux natures affichées côte à côte dans le même graphe ne doivent pas partager une teinte :
  // la légende deviendrait le seul moyen de les distinguer. `OTHER` est l'exception assumée
  // (il reprend le bleu de COURT), il n'apparaît que marginalement.
  it('les natures « métier » portent des teintes distinctes', () => {
    const metier = SALE_NATURES.filter((n) => n !== 'OTHER');
    const tints = metier.map((n) => saleNatureTint(n, '#000'));
    expect(new Set(tints).size).toBe(metier.length);
  });
});
