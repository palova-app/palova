import { dueCentsFor } from '../reservationPricing';

describe('dueCentsFor', () => {
  const base = { type: 'COURT' as const, tariffCents: 2000 };

  it('prix non décidé + total 0 → repli sur le tarif du terrain (comportement historique)', () => {
    expect(dueCentsFor({ ...base, priceSet: false, totalPriceCents: 0 })).toBe(2000);
  });

  it('prix non décidé + total renseigné → le total gagne', () => {
    expect(dueCentsFor({ ...base, priceSet: false, totalPriceCents: 1500 })).toBe(1500);
  });

  it('prix non décidé sur un cours → 0 (le repli tarif ne vaut que pour un terrain)', () => {
    expect(dueCentsFor({ type: 'COACHING', tariffCents: 2000, priceSet: false, totalPriceCents: 0 })).toBe(0);
  });

  it('prix DÉCIDÉ à 0 € → 0, le tarif ne revient jamais par la fenêtre', () => {
    expect(dueCentsFor({ ...base, priceSet: true, totalPriceCents: 0 })).toBe(0);
  });

  it('prix DÉCIDÉ sur un cours → le montant décidé, pas 0', () => {
    expect(dueCentsFor({ type: 'COACHING', tariffCents: 0, priceSet: true, totalPriceCents: 3500 })).toBe(3500);
  });

  it('un total illisible ne descend jamais sous 0', () => {
    expect(dueCentsFor({ ...base, priceSet: true, totalPriceCents: Number.NaN })).toBe(0);
  });

  it('un total négatif est ramené à 0', () => {
    expect(dueCentsFor({ ...base, priceSet: true, totalPriceCents: -500 })).toBe(0);
  });
});
