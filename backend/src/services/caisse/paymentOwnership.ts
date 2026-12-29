/**
 * « Je me suis trompé de joueur » — que devient ce qu'il avait payé ? Module PUR, aucun I/O.
 *
 * La règle, tranchée par Emil : **l'argent suit la PLACE, l'avantage suit la PERSONNE.**
 *
 * Sans elle, remplacer un joueur réglé laissait son paiement ORPHELIN : `Payment.participantId`
 * est en `onDelete: SetNull`, donc l'argent restait sur la réservation sans être attribué à
 * personne — la place du remplaçant réapparaissait due alors que le club avait bien encaissé.
 */

/** Moyens qui constatent un ENCAISSEMENT réel : le club a l'argent, la place est payée. */
const MONEY_METHODS: readonly string[] = [
  'CASH', 'CARD', 'TRANSFER', 'ONLINE', 'OTHER', 'VOUCHER', 'CHEQUE', 'CLUB',
];

/**
 * Ce paiement suit-il la place (⇒ transféré au remplaçant) ou la personne (⇒ rendu) ?
 *
 * ⚠️ `SUBSCRIPTION` et `MEMBER` ne portent AUCUN flux d'argent : ce sont les avantages
 * personnels de celui qui s'en va. `PACK_CREDIT` et `WALLET` sont son crédit nominatif — les
 * transférer offrirait au remplaçant une entrée de carnet qu'il n'a pas achetée, et priverait
 * l'ancien de la sienne.
 *
 * ⚠️ **Liste EXPLICITE, jamais « tout sauf »** : un moyen inconnu ne suit PAS la place. Un
 * faux transfert donne un avantage à qui ne l'a pas payé et ne se voit nulle part ; un
 * remboursement de trop se voit au comptoir et se rattrape.
 */
export function paymentFollowsPlace(method: unknown): boolean {
  return typeof method === 'string' && MONEY_METHODS.includes(method);
}

export interface OwnedPayment {
  id: string;
  method?: unknown;
  amount?: unknown;
  refundedAmount?: unknown;
}

export interface PersonalPayment extends OwnedPayment {
  /** Ce qu'il reste à rendre, EN CENTIMES — le service de remboursement attend des euros,
   *  mais tout calcul intermédiaire en flottant finirait par perdre un centime. */
  remainingCents: number;
}

const cents = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

/**
 * Range les paiements d'une place entre ceux à TRANSFÉRER au remplaçant et ceux à RENDRE à
 * celui qui part.
 *
 * ⚠️ Un paiement déjà entièrement remboursé sort des deux listes : le transférer afficherait
 * une place payée qui ne l'est pas, et le rembourser à nouveau lèverait `ALREADY_REFUNDED`.
 */
export function splitParticipantPayments(payments: OwnedPayment[]): {
  follows: OwnedPayment[];
  personal: PersonalPayment[];
} {
  const follows: OwnedPayment[] = [];
  const personal: PersonalPayment[] = [];
  for (const p of payments) {
    const remainingCents = cents(p.amount) - cents(p.refundedAmount);
    if (remainingCents <= 0) continue;
    if (paymentFollowsPlace(p.method)) follows.push(p);
    else personal.push({ ...p, remainingCents });
  }
  return { follows, personal };
}
