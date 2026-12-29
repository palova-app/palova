import { paymentFollowsPlace, splitParticipantPayments } from '../paymentOwnership';

/**
 * « Je me suis trompé de joueur » : que devient ce qu'il avait payé ?
 *
 * La règle tranchée par Emil : **l'argent suit la PLACE, l'avantage suit la PERSONNE.**
 */

describe('paymentFollowsPlace', () => {
  // Le club a l'argent en caisse, et la place EST payée : elle le reste pour son occupant
  // suivant. Rembourser puis ré-encaisser la même somme au comptoir n'aurait aucun sens.
  it.each(['CASH', 'CARD', 'CHEQUE', 'TRANSFER', 'VOUCHER', 'ONLINE', 'OTHER', 'CLUB'])(
    '%s est de l’argent : il suit la place',
    (m) => expect(paymentFollowsPlace(m)).toBe(true),
  );

  // Aucun flux d'argent, ou un crédit nominatif : ça appartient à la personne qui s'en va.
  // Le transférer donnerait au remplaçant un droit qu'il n'a pas acheté, et priverait
  // l'ancien de son entrée de carnet ou de sa journée d'abonnement.
  it.each(['SUBSCRIPTION', 'MEMBER', 'PACK_CREDIT', 'WALLET'])(
    '%s est un avantage personnel : il repart avec le joueur',
    (m) => expect(paymentFollowsPlace(m)).toBe(false),
  );

  // ⚠️ Défaut SÛR sur un moyen inconnu : on ne transfère pas. Un faux transfert donne un
  // avantage à quelqu'un qui ne l'a pas payé ; un faux remboursement se voit et se rattrape
  // au comptoir.
  it('un moyen inconnu ne suit PAS la place (défaut sûr)', () => {
    expect(paymentFollowsPlace('CRYPTO_2030')).toBe(false);
    expect(paymentFollowsPlace(undefined)).toBe(false);
  });
});

describe('splitParticipantPayments', () => {
  const p = (id: string, method: string, over: Partial<{ amount: unknown; refundedAmount: unknown }> = {}) =>
    ({ id, method, amount: '9.50', refundedAmount: '0', ...over });

  it('sépare l’argent (transféré) de l’avantage (rendu)', () => {
    const { follows, personal } = splitParticipantPayments([
      p('a', 'CASH'), p('b', 'SUBSCRIPTION'), p('c', 'CARD'), p('d', 'PACK_CREDIT'),
    ]);
    expect(follows.map((x) => x.id)).toEqual(['a', 'c']);
    expect(personal.map((x) => x.id)).toEqual(['b', 'd']);
  });

  // Un paiement déjà remboursé n'a plus rien à donner : le transférer afficherait une place
  // payée qui ne l'est pas, et le rembourser une seconde fois lèverait ALREADY_REFUNDED.
  it('ignore ce qui est déjà entièrement remboursé, des deux côtés', () => {
    const { follows, personal } = splitParticipantPayments([
      p('a', 'CASH', { refundedAmount: '9.50' }),
      p('b', 'SUBSCRIPTION', { refundedAmount: '9.50' }),
    ]);
    expect(follows).toEqual([]);
    expect(personal).toEqual([]);
  });

  it('garde un paiement partiellement remboursé, pour ce qu’il en reste', () => {
    const { follows, personal } = splitParticipantPayments([
      p('a', 'CASH', { refundedAmount: '4.00' }),
      p('b', 'WALLET', { refundedAmount: '4.00' }),
    ]);
    expect(follows.map((x) => x.id)).toEqual(['a']);
    expect(personal.map((x) => [x.id, x.remainingCents])).toEqual([['b', 550]]);
  });

  it('rend le reste à rembourser en centimes, jamais en euros flottants', () => {
    const { personal } = splitParticipantPayments([p('b', 'SUBSCRIPTION', { amount: '12.35' })]);
    expect(personal[0].remainingCents).toBe(1235);
  });

  it('une place sans paiement ne donne rien à faire', () => {
    expect(splitParticipantPayments([])).toEqual({ follows: [], personal: [] });
  });
});
