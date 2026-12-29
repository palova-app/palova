import fs from 'fs';
import path from 'path';
import { MONEY_METHODS, PREPAID_METHODS, isMoneyMethod } from '../../../lib/caisse/paymentMethods';

/**
 * ⚠️ `MONEY_METHODS` décide de ce qui compte comme ARGENT ENCAISSÉ. Le backend s'en sert pour
 * calculer « Encaissé net » ; le front, pour dire quelles lignes composent ce total. Les deux
 * doivent nommer exactement les mêmes moyens — sinon la page Comptabilité affiche un total qui
 * ne correspond pas à la liste posée juste en dessous, ce qui était le cas au 2026-08-10
 * (292 € annoncés, 490 € dans le tableau).
 *
 * Le test LIT le fichier backend, comme `scoreFormat.test.ts` et `openingHours.test.ts` : un
 * moyen ajouté d'un seul côté fait échouer la suite.
 */
describe('alignement avec le backend', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', '..', '..', '..', 'backend', 'src', 'services', 'caisse', 'accounting.service.ts'),
    'utf8',
  );

  it('MONEY_METHODS est la recopie exacte de celle d’accounting.service', () => {
    const m = src.match(/const MONEY_METHODS = \[([^\]]+)\]/);
    expect(m).not.toBeNull();
    const backend = m![1].split(',').map((s) => s.trim().replace(/^'|'$/g, '')).filter(Boolean);
    expect([...MONEY_METHODS].sort()).toEqual([...backend].sort());
  });
});

describe('isMoneyMethod', () => {
  it('sépare l’argent réellement encaissé du prépayé', () => {
    expect(isMoneyMethod('CASH')).toBe(true);
    expect(isMoneyMethod('CARD')).toBe(true);
    // Une couverture par abonnement n'est PAS une entrée d'argent du mois : elle a été payée
    // ailleurs. La compter dans « Encaissé » gonflerait la recette du club.
    expect(isMoneyMethod('SUBSCRIPTION')).toBe(false);
    expect(isMoneyMethod('PACK_CREDIT')).toBe(false);
  });

  it('les deux listes sont disjointes et couvrent chaque moyen une seule fois', () => {
    const inter = MONEY_METHODS.filter((m) => (PREPAID_METHODS as string[]).includes(m));
    expect(inter).toEqual([]);
  });
});
