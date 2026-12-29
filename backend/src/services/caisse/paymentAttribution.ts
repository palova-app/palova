import { isMoney } from './accounting.service';

/**
 * À QUI revient un euro encaissé sur une réservation — module sans I/O.
 *
 * ⚠️ **Point de passage UNIQUE de l'attribution.** La fiche membre et le tableau de bord
 * posent tous deux la question « combien ce joueur a-t-il dépensé ici ? » : deux réponses
 * différentes du même euro, à deux clics d'écart, se contrediraient (famille des « DEUX
 * grilles jumelles »). La RÈGLE vit ici ; chaque appelant garde ses propres accumulations.
 *
 * ⚠️ Ce module ne décide PAS de ce qui est de l'argent : c'est `isMoney`
 * (`accounting.service`), et lui seul, qui écarte le prépayé — abonnement, carnet,
 * porte-monnaie — dont l'euro est entré le jour de la VENTE, pas ce jour-là.
 */

export interface AttributablePayment {
  amount: unknown;
  method: string;
  /** Place du joueur à qui ce paiement est rattaché ; `null` = paiement « résa » global. */
  participantId: string | null;
  refunds?: Array<{ amount: unknown }>;
}

/** Le joueur qu'on regarde, vu depuis la réservation. */
export interface PaymentClaimant {
  /** Sa ligne de participation, ou `null` s'il n'en a pas (titulaire sans roster). */
  participantId: string | null;
  isOrganizer: boolean;
}

const cents = (v: unknown) => { const n = Math.round(Number(v) * 100); return Number.isFinite(n) ? n : 0; };

/**
 * ⚠️ Un paiement porté par une place revient à CETTE place ; un paiement « résa » global
 * revient à l'ORGANISATEUR, et à personne d'autre — c'est lui qui a réglé le terrain.
 */
export function paymentBelongsTo(p: AttributablePayment, who: PaymentClaimant): boolean {
  return p.participantId ? p.participantId === who.participantId : who.isOrganizer;
}

/** L'argent NET (remboursements déduits) qu'un joueur a réellement versé sur une réservation. */
export function attributedNetCents(
  payments: readonly AttributablePayment[],
  who: PaymentClaimant,
): number {
  let total = 0;
  for (const p of payments) {
    if (!paymentBelongsTo(p, who) || !isMoney(p.method)) continue;
    total += cents(p.amount) - (p.refunds ?? []).reduce((s, r) => s + cents(r.amount), 0);
  }
  return total;
}
