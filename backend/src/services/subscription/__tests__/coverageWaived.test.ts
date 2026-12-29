import { coverageWaived } from '../subscriptionCoverage';

/**
 * « Le club a RETIRÉ la couverture d'abonnement de cette place. »
 *
 * Le bug que ce prédicat ferme (signalé au comptoir) : annuler la couverture d'un joueur
 * abonné ne faisait RIEN à l'écran. Le remboursement partait bien, mais la page recharge en
 * appelant `autoApplySubscriptions()` — qui voyait une place redevenue due et un abonné, et
 * reposait la couverture dans la seconde. Un geste manuel explicite défait par un automatisme.
 */

const pay = (over: Partial<{ method: string; amount: unknown; refundedAmount: unknown }> = {}) => ({
  method: 'SUBSCRIPTION', amount: '9.50', refundedAmount: '0', ...over,
});

describe('coverageWaived', () => {
  it('une place sans aucun paiement n’a rien de retiré', () => {
    expect(coverageWaived([])).toBe(false);
  });

  it('une couverture d’abonnement INTACTE ne bloque pas le balayage', () => {
    expect(coverageWaived([pay()])).toBe(false);
  });

  it('une couverture d’abonnement REMBOURSÉE bloque le balayage — c’est tout l’objet', () => {
    expect(coverageWaived([pay({ refundedAmount: '9.50' })])).toBe(true);
  });

  // Le club a rendu une partie de la couverture : il a manifesté son intention sur cette
  // place. Recompléter le reste serait défaire son geste à moitié.
  it('un remboursement PARTIEL de la couverture bloque aussi', () => {
    expect(coverageWaived([pay({ refundedAmount: '4.00' })])).toBe(true);
  });

  // ⚠️ Le remboursement d'un paiement en ARGENT ne dit rien de l'abonnement : le joueur a payé
  // en espèces, le club l'a rendu, et son abonnement doit pouvoir couvrir la place ensuite.
  it('rembourser des espèces ne retire PAS le droit à l’abonnement', () => {
    expect(coverageWaived([pay({ method: 'CASH', refundedAmount: '9.50' })])).toBe(false);
  });

  it('repère la couverture retirée parmi d’autres paiements', () => {
    expect(coverageWaived([
      pay({ method: 'CASH', amount: '10.00' }),
      pay({ refundedAmount: '9.50' }),
    ])).toBe(true);
  });

  // Montants illisibles (null, undefined, chaîne vide) : défaut SÛR = on ne bloque pas, le
  // balayage garde son comportement d'avant plutôt que de priver un abonné en silence.
  it('un montant illisible ne bloque rien (défaut sûr)', () => {
    expect(coverageWaived([pay({ refundedAmount: null })])).toBe(false);
    expect(coverageWaived([pay({ refundedAmount: undefined })])).toBe(false);
  });
});
