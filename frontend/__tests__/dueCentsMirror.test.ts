import { readFileSync } from 'fs';
import { join } from 'path';
import { dueCents } from '@/lib/caisse/caisse';

// Modèle `scoreFormat.test.ts` : on LIT le fichier backend pour que les deux implémentations
// de la règle de prix ne puissent pas dériver l'une de l'autre.
const backend = readFileSync(
  join(process.cwd(), '..', 'backend', 'src', 'services', 'reservation', 'reservationPricing.ts'),
  'utf8',
);

describe('dueCents — miroir de reservationPricing.ts', () => {
  it('le module backend énonce bien la règle priceSet (sinon ce miroir ne veut rien dire)', () => {
    expect(backend).toContain('if (input.priceSet) return total;');
  });

  const rv = (over: Record<string, unknown> = {}) => ({
    type: 'COURT' as const,
    totalPrice: '0.00',
    startTime: '2026-08-22T15:00:00.000Z',
    endTime: '2026-08-22T16:30:00.000Z',
    ...over,
  });
  const court = { price: '20.00', offPeakPrice: null };

  it('prix décidé à 0 € → 0, pas le tarif', () => {
    expect(dueCents(rv({ priceSet: true }), court, null, 'UTC')).toBe(0);
  });

  it('prix décidé à 18,50 € sur un cours → 1850 (le type ne dicte plus rien)', () => {
    expect(dueCents(rv({ type: 'COACHING', priceSet: true, totalPrice: '18.50' }), court, null, 'UTC')).toBe(1850);
  });

  it('prix non décidé et total 0 → tarif du terrain (comportement historique inchangé)', () => {
    expect(dueCents(rv(), court, null, 'UTC')).toBe(2000);
  });

  it('prix non décidé sur un cours → 0', () => {
    expect(dueCents(rv({ type: 'COACHING' }), court, null, 'UTC')).toBe(0);
  });

  it('dueAmount du serveur reste prioritaire sur tout', () => {
    expect(dueCents(rv({ priceSet: true, dueAmount: '12.50' }), court, null, 'UTC')).toBe(1250);
  });
});
