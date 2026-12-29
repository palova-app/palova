import { rateInForce, splitVat, isValidVatRate, type VatRateRow } from '../vatRates';

/**
 * ⚠️ Les prix de Palova sont TTC (les CGV du club le disent). La TVA se DÉDUIT donc du montant
 * encaissé. L'ajouter au-dessus annoncerait au comptable un chiffre d'affaires supérieur à ce
 * que la caisse a reçu.
 */

const r = (nature: string, rate: number, startsAt: string): VatRateRow =>
  ({ nature, rate, startsAt: new Date(startsAt) });

describe('rateInForce', () => {
  const rows = [
    r('COURT', 19.6, '2010-01-01T00:00:00Z'),
    r('COURT', 20, '2014-01-01T00:00:00Z'),
    r('COACHING', 10, '2014-01-01T00:00:00Z'),
  ];

  // ⚠️ LE test de ce module : un club qui corrige son taux ne doit pas réécrire le passé.
  // Un export déjà remis au comptable ne change jamais de valeur.
  it('rend le taux en vigueur À LA DATE, pas le taux courant', () => {
    expect(rateInForce(rows, 'COURT', new Date('2012-06-01T00:00:00Z'))).toBe(19.6);
    expect(rateInForce(rows, 'COURT', new Date('2026-06-01T00:00:00Z'))).toBe(20);
  });

  it('s’applique dès la date d’effet, pas le lendemain', () => {
    expect(rateInForce(rows, 'COURT', new Date('2014-01-01T00:00:00Z'))).toBe(20);
  });

  // ⚠️ « Pas de taux renseigné » n'est PAS « exonéré à 0 % » : le premier doit se voir dans
  // l'export comme une ligne à corriger, le second est une décision du club.
  it('rend null avant toute date d’effet, et pour une nature inconnue', () => {
    expect(rateInForce(rows, 'COURT', new Date('2009-01-01T00:00:00Z'))).toBeNull();
    expect(rateInForce(rows, 'TOURNAMENT', new Date('2026-06-01T00:00:00Z'))).toBeNull();
    expect(rateInForce([], 'COURT', new Date('2026-06-01T00:00:00Z'))).toBeNull();
  });

  it('ne confond pas deux natures', () => {
    expect(rateInForce(rows, 'COACHING', new Date('2026-06-01T00:00:00Z'))).toBe(10);
  });

  it('se moque de l’ordre des lignes', () => {
    const desordre = [rows[1], rows[0]];
    expect(rateInForce(desordre, 'COURT', new Date('2012-06-01T00:00:00Z'))).toBe(19.6);
  });
});

describe('splitVat', () => {
  it('DÉDUIT la taxe d’un montant TTC, ne l’ajoute pas', () => {
    const s = splitVat(12000, 20);
    expect(s.grossCents).toBe(12000);
    expect(s.netCents).toBe(10000);
    expect(s.vatCents).toBe(2000);
  });

  it('gère un taux à virgule', () => {
    const s = splitVat(10550, 5.5);
    expect(s.grossCents).toBe(10550);
    expect(s.netCents).toBe(10000);
    expect(s.vatCents).toBe(550);
  });

  // ⚠️ C'est la TAXE qui absorbe l'arrondi, jamais le total : sans ça, la somme des HT + TVA
  // d'un export ne retomberait pas sur l'encaissé, et le comptable chercherait le centime.
  it('HT + TVA retombe TOUJOURS sur le TTC, au centime', () => {
    for (const gross of [1, 7, 13, 99, 333, 1234, 99999]) {
      for (const rate of [20, 10, 5.5, 2.1]) {
        const s = splitVat(gross, rate);
        expect(s.netCents + s.vatCents).toBe(gross);
      }
    }
  });

  it('sans taux renseigné, tout est en HT et la taxe est nulle', () => {
    const s = splitVat(12000, null);
    expect(s.netCents).toBe(12000);
    expect(s.vatCents).toBe(0);
    expect(s.rate).toBeNull();
  });

  // Un club non assujetti déclare 0 % : c'est une décision, pas un trou — le taux est rendu.
  it('un taux à 0 % est une exonération assumée, pas un trou', () => {
    const s = splitVat(12000, 0);
    expect(s.vatCents).toBe(0);
    expect(s.rate).toBe(0);
  });

  it('un remboursement (montant négatif) se décompose aussi', () => {
    const s = splitVat(-12000, 20);
    expect(s.grossCents).toBe(-12000);
    expect(s.netCents + s.vatCents).toBe(-12000);
    expect(s.vatCents).toBeLessThan(0);
  });
});

describe('isValidVatRate', () => {
  it('accepte les taux français', () => {
    for (const t of [20, 10, 5.5, 2.1, 0]) expect(isValidVatRate(t)).toBe(true);
  });

  it('refuse hors bornes, non fini, et plus fin que le dixième de point', () => {
    expect(isValidVatRate(-1)).toBe(false);
    expect(isValidVatRate(101)).toBe(false);
    expect(isValidVatRate(NaN)).toBe(false);
    expect(isValidVatRate(20.55)).toBe(false);
    expect(isValidVatRate('20')).toBe(false);
  });
});
