import fs from 'fs';
import path from 'path';
import { PLATFORM_FEE_PER_PLACE_CENTS, feeCents, feeNotice, formatCentsEur } from '@/lib/booking/platformFee';

describe('miroir client du frais de réservation en ligne', () => {
  it('additionne le frais par place', () => {
    expect(feeCents(10, 1)).toBe(10);
    expect(feeCents(10, 4)).toBe(40);
  });

  it('frais éteint ou absent → 0, aucun texte', () => {
    expect(feeCents(0, 4)).toBe(0);
    expect(feeCents(undefined, 4)).toBe(0);
    expect(feeNotice(0, 2)).toBeNull();
  });

  it('formate la mention', () => {
    expect(formatCentsEur(1010)).toBe('10,10 €');
    expect(feeNotice(10, 2)).toBe('dont 0,20 € de frais de réservation en ligne (non remboursés si vous annulez)');
  });
});

// Même garde-fou que `openingHours.test.ts` : ce test LIT le fichier backend.
describe('alignement avec le module backend', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', '..', '..', '..', 'backend', 'src', 'services', 'caisse', 'platformFee.ts'),
    'utf8',
  );

  it('même montant par place', () => {
    expect(src).toContain(`export const PLATFORM_FEE_PER_PLACE_CENTS = ${PLATFORM_FEE_PER_PLACE_CENTS};`);
  });
});
