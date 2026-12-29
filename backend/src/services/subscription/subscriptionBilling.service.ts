import { Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { serializableTx } from '../../db/serializable';
import { PackageService } from '../caisse/package.service';
import { StripeService } from '../caisse/stripe.service';
import { SubscriptionService } from './subscription.service';
import { releaseCoverageFrom } from './subscriptionCoverage';
import {
  addMonths, nextAnchorAfter, planSellability, renewalDeadline, toSellabilityShape, COVERING_STATUSES,
} from './subscriptionPeriod';

export class SubscriptionBillingService {
  private stripe = new StripeService();

  /** Souscription à une offre reconduite. En ligne uniquement : la caisse ne passe jamais ici. */
  async subscribe(clubId: string, userId: string, planId: string) {
    const plan = await prisma.subscriptionPlan.findUnique({ where: { id: planId } });
    if (!plan || plan.clubId !== clubId) throw new Error('PLAN_NOT_FOUND');
    if (plan.billingMode !== 'RECURRING') throw new Error('PLAN_NOT_SELLABLE');

    const now = new Date();
    const shape = toSellabilityShape(plan);
    // `canSellOnline: true` : la vraie porte (Stripe ACTIVE + socle légal complet) est celle
    // de `createRecurringSubscription` juste en dessous, qui refuse avec un motif exploitable.
    // La rejouer ici coûterait une lecture de club de plus pour la même décision.
    const { sellable } = planSellability(shape, now, { canSellOnline: true, channel: 'ONLINE' });
    if (!sellable) throw new Error('PLAN_NOT_SELLABLE');

    const membership = await prisma.clubMembership.findUnique({
      where: { userId_clubId: { userId, clubId } },
    });
    if (!membership) throw new Error('MEMBER_NOT_FOUND');

    // ⚠️ Un doublon ne coûte pas une ligne en trop : c'est un SECOND prélèvement mensuel, qui
    // repartira tout seul chaque mois. Un double clic ou un retour arrière du navigateur suffit,
    // et Stripe ne dédoublonne pas (`subscriptions.create` accepte deux abonnements identiques
    // pour le même client). Un abonnement ANNULÉ, lui, ne bloque rien : on peut se réabonner.
    const deja = await prisma.subscription.findFirst({
      where: { clubId, userId, planId: plan.id, status: { in: [...COVERING_STATUSES] } },
      select: { id: true },
    });
    if (deja) throw new Error('ALREADY_SUBSCRIBED');

    // Sur une saison, on aligne le cycle sur le jour du mois d'ouverture : Stripe facture
    // immédiatement la fraction jusqu'au prochain anniversaire, puis des périodes pleines.
    const billingCycleAnchor = plan.fixedStartAt && plan.fixedEndAt
      ? nextAnchorAfter(plan.fixedStartAt, now)
      : null;

    const { stripeSubscriptionId, currentPeriodEnd } = await this.stripe.createRecurringSubscription({
      clubId, userId, planId: plan.id, planName: plan.name,
      priceCents: shape.priceCents, periodMonths: plan.periodMonths,
      cancelAt: plan.fixedEndAt ?? null,
      billingCycleAnchor,
    });

    // Ligne Palova écrite TOUT DE SUITE : `subscriptions.create` a déjà renvoyé la période
    // courante, inutile d'attendre `invoice.paid` pour ouvrir les droits. Le webhook n'est
    // que le filet idempotent (même schéma que l'achat unique, `OfferService`).
    const startedAt = now;
    const expiresAt = currentPeriodEnd ?? addMonths(now, plan.periodMonths);
    const data = SubscriptionService.periodCreateData({ clubId, userId, plan, startedAt, expiresAt });

    return prisma.subscription.create({
      data: {
        ...data,
        stripeSubscriptionId,
        renewalDeadlineAt: renewalDeadline({
          billingMode: plan.billingMode,
          periodMonths: plan.periodMonths,
          // Fin d'engagement RELUE de `periodCreateData` (source unique) plutôt que recalculée.
          commitmentEndsAt: data.commitmentEndsAt,
          expiresAt,
        }, now),
      },
    });
  }

  /**
   * Facture réglée : encaissement tracé + prolongation des droits.
   *
   * L'idempotence passe par `stripePaymentIntentId` — la facture Stripe en porte un, donc le
   * mécanisme déjà en place pour les achats one-shot fonctionne tel quel, sans colonne
   * `stripeInvoiceId` supplémentaire. Appelé par le webhook, qui peut rejouer.
   */
  async onInvoicePaid(args: {
    stripeSubscriptionId: string; paymentIntentId: string;
    amountCents: number; periodEnd: Date;
  }) {
    return serializableTx(async (tx) => {
      const already = await tx.payment.findFirst({
        where: { stripePaymentIntentId: args.paymentIntentId }, select: { id: true },
      });
      if (already) return null;

      const sub = await tx.subscription.findUnique({
        where: { stripeSubscriptionId: args.stripeSubscriptionId },
        include: { plan: { select: { name: true } } },
      });
      if (!sub) {
        // ⚠️ Message VOLONTAIREMENT hors UPPER_SNAKE_CASE. `stripe-webhooks.ts` traite tout
        // code métier en UPPER_SNAKE_CASE comme TERMINAL : il répond 200 et Stripe ne rejoue
        // JAMAIS. Or l'absence de ligne ici est presque toujours une COURSE — la facture de
        // la première échéance peut précéder le commit de `subscribe()` — qui se répare
        // d'elle-même au rejeu suivant. Un code propre ici perdrait un paiement encaissé :
        // ne pas « nettoyer » ce message en SUBSCRIPTION_NOT_FOUND.
        throw new Error('abonnement Stripe introuvable, rejeu attendu');
      }

      const receiptNo = await PackageService.nextReceiptNo(tx, sub.clubId);
      await tx.payment.create({
        data: {
          clubId: sub.clubId, subscriptionId: sub.id,
          amount: new Prisma.Decimal(args.amountCents).div(100),
          method: 'ONLINE', status: 'CAPTURED',
          stripePaymentIntentId: args.paymentIntentId, receiptNo,
          note: `Abonnement ${sub.plan.name} — échéance`,
        },
      });

      const now = new Date();
      return tx.subscription.update({
        where: { id: sub.id },
        data: {
          // PAST_DUE → ACTIVE : la relance Stripe a abouti.
          status: 'ACTIVE',
          expiresAt: args.periodEnd,
          // Recalculé à CHAQUE échéance, sinon l'avis de reconduction resterait calé sur la
          // première période et ne repartirait jamais.
          renewalDeadlineAt: renewalDeadline({ ...sub, expiresAt: args.periodEnd }, now),
        },
      });
    }, { timeout: 10_000 });
  }

  /** Facture impayée : statut d'alerte. Les droits tombent d'eux-mêmes via expiresAt. */
  async onInvoiceFailed(stripeSubscriptionId: string) {
    await prisma.subscription.updateMany({
      where: { stripeSubscriptionId }, data: { status: 'PAST_DUE' },
    });
  }

  /** Abonnement supprimé chez Stripe (fin d'arrêt programmé, échecs épuisés, geste au dashboard). */
  async onStripeSubscriptionDeleted(stripeSubscriptionId: string) {
    const subs = await prisma.subscription.findMany({ where: { stripeSubscriptionId }, select: { id: true } });
    await prisma.subscription.updateMany({
      where: { stripeSubscriptionId }, data: { status: 'CANCELLED' },
    });
    await releaseCoverageFrom(prisma, (subs ?? []).map((s) => s.id), new Date());
  }
}
