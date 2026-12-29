import { paymentBelongsTo, attributedNetCents } from '../paymentAttribution';

const p = (over: Partial<Parameters<typeof attributedNetCents>[0][number]> = {}) => ({
  amount: 25, method: 'CASH', participantId: null as string | null, refunds: [] as Array<{ amount: unknown }>,
  ...over,
});

describe('paymentBelongsTo', () => {
  it('un paiement porte par la place du joueur lui revient', () => {
    expect(paymentBelongsTo(p({ participantId: 'pp-1' }), { participantId: 'pp-1', isOrganizer: false })).toBe(true);
    expect(paymentBelongsTo(p({ participantId: 'pp-1' }), { participantId: 'pp-2', isOrganizer: true })).toBe(false);
  });

  // ⚠️ Un paiement « résa » GLOBAL (sans participant) revient à l'ORGANISATEUR, et à personne
  // d'autre : c'est lui qui a réglé le terrain au comptoir.
  it('un paiement global revient a l organisateur, jamais a un invite', () => {
    expect(paymentBelongsTo(p(), { participantId: 'pp-2', isOrganizer: true })).toBe(true);
    expect(paymentBelongsTo(p(), { participantId: 'pp-2', isOrganizer: false })).toBe(false);
  });
});

describe('attributedNetCents', () => {
  it('somme ce qui revient au joueur', () => {
    expect(attributedNetCents([p({ participantId: 'pp-1' })], { participantId: 'pp-1', isOrganizer: false })).toBe(2500);
  });

  /**
   * ⚠️ Le PRÉPAYÉ n'est pas de l'argent qui rentre : l'euro est entré à la vente de
   * l'abonnement, du carnet ou de la recharge du porte-monnaie. Le compter ici doublerait ce
   * qu'on attribue au joueur. C'est `isMoney` (accounting.service) qui en décide, et lui seul.
   */
  it('ignore les moyens qui ne sont pas de l argent', () => {
    for (const method of ['SUBSCRIPTION', 'MEMBER', 'PACK_CREDIT', 'WALLET']) {
      expect(attributedNetCents([p({ method })], { participantId: null, isOrganizer: true })).toBe(0);
    }
  });

  it('retranche les remboursements une seule fois', () => {
    expect(attributedNetCents([p({ refunds: [{ amount: 10 }] })], { participantId: null, isOrganizer: true })).toBe(1500);
  });

  it('ne descend pas sous zero sur un montant illisible', () => {
    expect(attributedNetCents([p({ amount: 'nawak' })], { participantId: null, isOrganizer: true })).toBe(0);
  });
});

/**
 * ⚠️ Garde de SOURCE : la fiche membre a longtemps porté sa propre copie de `MONEY_METHODS`
 * et sa propre règle d'attribution, écrites à la main. Deux réponses au même euro, à deux
 * clics d'écart, finissent par se contredire.
 *
 * (`package.service` et `paymentOwnership` en portent encore une copie sur cette branche :
 * elles sont consolidées par le chantier « comptabilité premium », en cours en parallèle.
 * Ne pas élargir cette garde avant son merge, elle rougirait pour le travail d'un autre.)
 */
describe('la fiche membre ne redeclare rien', () => {
  const source = () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('fs');
    return fs.readFileSync(require.resolve('../../player/memberStats.service'), 'utf8') as string;
  };

  it('importe isMoney au lieu de le recopier', () => {
    expect(source()).not.toMatch(/const\s+MONEY_METHODS\s*=/);
    expect(source()).toMatch(/import\s*\{\s*isMoney\s*\}\s*from\s*'\.\.\/caisse\/accounting\.service'/);
  });

  it('passe par la regle partagee d attribution', () => {
    expect(source()).toMatch(/paymentBelongsTo\(/);
  });
});
