import { Prisma, PaymentMethod } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { serializableTx } from '../../db/serializable';
import { stripe } from '../../db/stripe';

const cents = (v: unknown) => { const n = Math.round(Number(v) * 100); return Number.isFinite(n) ? n : 0; };

/** Montant fini, strictement positif, sans fraction de centime. */
export function isCentAmount(v: unknown): v is number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return false;
  return Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
}

const PREPAID_METHODS: string[] = ['PACK_CREDIT', 'WALLET'];
const VALID_METHODS: string[] = ['CASH', 'CARD', 'TRANSFER', 'ONLINE', 'OTHER', 'VOUCHER', 'PACK_CREDIT', 'WALLET', 'MEMBER'];

export class RefundService {
  /**
   * Rembourse (total ou partiel) un Payment. Montant positif, ≤ (payé − déjà remboursé).
   * Transaction Serializable : incrément conditionnel de refundedAmount (anti-double /
   * anti-course, count===0 → ALREADY_REFUNDED), création du Refund, recalcul du status,
   * et recrédit du MemberPackage si le paiement source était du prépayé.
   */
  async refund(params: {
    paymentId: string;
    clubId: string;
    amount: number;
    reason?: string;
    method?: string;
    createdByUserId?: string;
    /**
     * Frais de réservation en ligne Palova (`Payment.platformFeeCents`) : `keep` quand c'est le
     * payeur lui-même qui renonce (il annule, se désinscrit, quitte la partie) ; `return` dans
     * tous les autres cas (le club annule ou retire, l'organisateur annule pour les autres, geste
     * du club). Le frais n'est rendu que par le remboursement qui SOLDE le paiement — un geste
     * partiel ne le rend jamais. Obligatoire pour que chaque appelant choisisse (spec 2026-11-28).
     */
    feeRefund: 'keep' | 'return';
  }) {
    // ⚠️ Un montant MONÉTAIRE : fini, positif, exprimable en centimes. 0,001 € ou 1,005 € ne
    // correspondent à aucun remboursement possible, et Infinity passait tous les autres tests.
    if (!isCentAmount(params.amount)) throw new Error('VALIDATION_ERROR');

    const payment = await prisma.payment.findUnique({ where: { id: params.paymentId } });
    if (!payment || payment.clubId !== params.clubId) throw new Error('PAYMENT_NOT_FOUND');

    const amountCents     = cents(params.amount);
    const paidCents       = cents(payment.amount);
    const alreadyCents    = cents(payment.refundedAmount);
    const refundableCents = paidCents - alreadyCents;
    if (amountCents > refundableCents) throw new Error('REFUND_EXCEEDS_PAID');

    const newRefundedCents = alreadyCents + amountCents;
    const newStatus = newRefundedCents >= paidCents ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
    // Le Decimal est bâti depuis les CENTIMES : une seule représentation de ce montant, celle
    // qui part chez Stripe et celle qui s'écrit en base.
    const amount = new Prisma.Decimal(amountCents).div(100);

    const refundMethod = (VALID_METHODS.includes(params.method ?? '')
      ? params.method
      : payment.method) as PaymentMethod;

    const pkg = PREPAID_METHODS.includes(payment.method) && payment.sourcePackageId
      ? await prisma.memberPackage.findUnique({ where: { id: payment.sourcePackageId } })
      : null;

    const viaStripe = payment.method === 'ONLINE' && !!payment.stripePaymentIntentId;
    // Le frais Palova ne vit pas dans `Payment.amount` : quand on le rend, Stripe rembourse
    // prix + frais au joueur et reprend le frais à Palova (`refund_application_fee`). La base,
    // elle, n'enregistre que la part du club (`amount`), comme toujours.
    const feeCents = payment.platformFeeCents ?? 0;
    const returnFee = viaStripe && params.feeRefund === 'return' && feeCents > 0
      && !payment.platformFeeRefunded && newRefundedCents >= paidCents;

    if (viaStripe) {
      const club = await prisma.club.findUnique({
        where: { id: params.clubId },
        select: { stripeAccountId: true },
      });
      if (!club?.stripeAccountId) throw new Error('STRIPE_NOT_CONFIGURED');

      // ⚠️ ON RÉSERVE LE MONTANT EN BASE AVANT D'APPELER STRIPE (2026-09-30). Dans l'ordre
      // inverse, deux partiels concurrents différents (5 € et 10 €) lisaient le même déjà-
      // remboursé, portaient deux clés d'idempotence distinctes, et Stripe remboursait les DEUX
      // pendant que la garde en base n'en comptait qu'un : 15 € rendus, 5 € au registre. La
      // réservation est un compare-and-set : la seconde demande échoue ici, avant tout effet.
      const reserved = await prisma.payment.updateMany({
        where: { id: payment.id, refundedAmount: payment.refundedAmount },
        data: { refundedAmount: { increment: amount } },
      });
      if (reserved.count === 0) throw new Error('ALREADY_REFUNDED');

      try {
        await stripe.refunds.create(
          returnFee
            ? { payment_intent: payment.stripePaymentIntentId!, amount: amountCents + feeCents, refund_application_fee: true }
            : { payment_intent: payment.stripePaymentIntentId!, amount: amountCents },
          {
            stripeAccount: club.stripeAccountId,
            // Même demande rejouée (réponse perdue) ⇒ même clé ⇒ Stripe ne rembourse qu'une fois.
            idempotencyKey: `refund:${payment.id}:${alreadyCents}:${amountCents}`,
          },
        );
      } catch (e) {
        // Stripe a refusé, ou sa réponse s'est perdue : on LIBÈRE la réservation pour que le
        // geste puisse être rejoué — avec la même clé, donc sans second remboursement si
        // Stripe l'avait en fait exécuté. Compare-and-set lui aussi : on ne retire que ce
        // qu'on a posé.
        await prisma.payment.updateMany({
          where: { id: payment.id, refundedAmount: new Prisma.Decimal(newRefundedCents).div(100) },
          data: { refundedAmount: { increment: amount.negated() } },
        });
        throw e;
      }
    }

    return serializableTx(async (tx) => {
      if (!viaStripe) {
        const res = await tx.payment.updateMany({
          where: { id: payment.id, refundedAmount: payment.refundedAmount },
          data: { refundedAmount: { increment: amount } },
        });
        if (res.count === 0) throw new Error('ALREADY_REFUNDED');
      }

      const refund = await tx.refund.create({
        data: {
          paymentId: payment.id,
          clubId: params.clubId,
          amount,
          reason: params.reason?.trim() || null,
          method: refundMethod,
          createdByUserId: params.createdByUserId ?? null,
        },
      });

      await tx.payment.update({
        where: { id: payment.id },
        data: { status: newStatus, ...(returnFee ? { platformFeeRefunded: true } : {}) },
      });

      if (pkg) {
        if (pkg.kind === 'ENTRIES') {
          // Une entrée est INDIVISIBLE : on ne la rend que si le remboursement solde le
          // paiement. Elle était rendue à chaque remboursement quel qu'en soit le montant,
          // alors que les partiels successifs sont explicitement autorisés (cf. la clé
          // d'idempotence Stripe ci-dessus) — N partiels rendaient donc N entrées pour UNE
          // consommée : un geste commercial du club, puis l'annulation du reste par le
          // joueur, suffisaient à fabriquer une entrée gratuite.
          if (newRefundedCents >= paidCents) {
            await tx.memberPackage.update({
              where: { id: pkg.id },
              data: { creditsRemaining: { increment: 1 } },
            });
          }
        } else {
          // Porte-monnaie : divisible, on rend exactement le montant remboursé.
          await tx.memberPackage.update({
            where: { id: pkg.id },
            data: { amountRemaining: { increment: amount } },
          });
        }
      }

      return refund;
    });
  }
}
