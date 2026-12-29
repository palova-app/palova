import { isDrawerMethod, expectedCashCents, varianceCents, isBusinessDate, DRAWER_METHODS } from '../cashDrawer';
import { MONEY_METHODS } from '../accounting.service';

describe('isDrawerMethod', () => {
  it('ne retient que les espèces', () => {
    expect(isDrawerMethod('CASH')).toBe(true);
    expect(isDrawerMethod('CARD')).toBe(false);
    expect(isDrawerMethod('TRANSFER')).toBe(false);
    expect(isDrawerMethod('ONLINE')).toBe(false);
  });

  // ⚠️ Le prépayé n'a jamais mis un billet dans le tiroir : un carnet consommé ne se compte pas.
  it('écarte le prépayé', () => {
    for (const m of ['PACK_CREDIT', 'WALLET', 'MEMBER', 'SUBSCRIPTION']) {
      expect(isDrawerMethod(m)).toBe(false);
    }
  });

  // ⚠️ Le tiroir est un SOUS-ENSEMBLE STRICT de l'argent encaissé. Les confondre ferait
  // compter au caissier des paiements par carte qu'il n'a jamais eus en main — et l'écart
  // deviendrait le montant de la journée entière.
  it('est un sous-ensemble strict des moyens d’argent', () => {
    for (const m of DRAWER_METHODS) expect(MONEY_METHODS).toContain(m);
    expect(DRAWER_METHODS.length).toBeLessThan(MONEY_METHODS.length);
  });
});

describe('expectedCashCents', () => {
  it('fond de caisse + encaissé − rendu', () => {
    expect(expectedCashCents(5000, 23000, 1500)).toBe(26500);
  });

  it('un tiroir ouvert à vide reste juste', () => {
    expect(expectedCashCents(0, 0, 0)).toBe(0);
  });

  it('peut descendre sous le fond de caisse si on a beaucoup rendu', () => {
    expect(expectedCashCents(5000, 1000, 8000)).toBe(-2000);
  });
});

describe('varianceCents', () => {
  it('positif quand il y a plus que prévu, négatif quand il manque', () => {
    expect(varianceCents(26500, 26500)).toBe(0);
    expect(varianceCents(26700, 26500)).toBe(200);
    expect(varianceCents(26000, 26500)).toBe(-500);
  });
});

describe('isBusinessDate', () => {
  it('accepte une journée ISO, refuse le reste', () => {
    expect(isBusinessDate('2026-09-13')).toBe(true);
    expect(isBusinessDate('13/09/2026')).toBe(false);
    expect(isBusinessDate('2026-09-13T00:00:00Z')).toBe(false);
    expect(isBusinessDate(20260913)).toBe(false);
    expect(isBusinessDate(null)).toBe(false);
  });
});
