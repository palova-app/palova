import { Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { serializableTx } from '../../db/serializable';
import { LEGAL_SOCLE_SELECT, clubLegalComplete } from '../club/legalSocle';
import { PackageService } from './package.service';
import { StripeService } from './stripe.service';
import { computeWindow, planSellability, priceNow, toSellabilityShape } from '../subscription/subscriptionPeriod';
import { SubscriptionService } from '../subscription/subscription.service';

/** Metadata posée sur les PaymentIntents d'achat d'offre (plan ou carnet). */
export interface OfferIntentMeta {
  offerPlanId?: string;
  offerPackageTemplateId?: string;
  offerUserId?: string;
  clubId?: string;
  offerCgvAcceptedAt?: string;
  offerCgvRevisionId?: string;
}

export class OfferService {
  /** Vitrine publique : formules actives si le club a opté, drapeau achat en ligne. */
  async listPublicOffers(slug: string) {
    const club = await prisma.club.findUnique({
      where: { slug },
      select: { id: true, status: true, showOffersPublicly: true, stripeAccountId: true, stripeAccountStatus: true, ...LEGAL_SOCLE_SELECT },
    });
    if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');
    if (!club.showOffersPublicly) return { plans: [], packages: [], onlinePurchase: false };
    const [rawPlans, packages] = await Promise.all([
      prisma.subscriptionPlan.findMany({
        where: { clubId: club.id },
        orderBy: { periodPrice: 'asc' },
        select: { id: true, name: true, description: true, imageUrl: true, isActive: true, billingMode: true, periodPrice: true, periodMonths: true, commitmentMonths: true, fixedStartAt: true, fixedEndAt: true, saleOpensAt: true, saleClosesAt: true, prorateSeason: true, offPeakOnly: true, benefit: true, discountPercent: true, dailyCap: true, weeklyCap: true, sportKeys: true, preRegistration: true },
      }),
      prisma.packageTemplate.findMany({
        where: { clubId: club.id, isActive: true },
        orderBy: { price: 'asc' },
        select: { id: true, name: true, description: true, imageUrl: true, kind: true, price: true, entriesCount: true, walletAmount: true, validityDays: true, sportKeys: true, preRegistration: true },
      }),
    ]);
    const onlinePurchase = !!club.stripeAccountId && club.stripeAccountStatus === 'ACTIVE' && clubLegalComplete(club);
    // Filtre EN MÉMOIRE par le module pur (quelques dizaines de lignes) plutôt qu'un `where`
    // SQL : la vitrine, la caisse et l'achat en ligne partagent ainsi UNE seule règle de
    // vendabilité. `isActive` sert au prédicat puis sort du payload public.
    const now = new Date();
    const plans = rawPlans
      .filter((p) => planSellability(toSellabilityShape(p), now, { canSellOnline: onlinePurchase, channel: 'ONLINE' }).sellable)
      // `priceNow` = ce que le joueur paiera vraiment aujourd'hui (prorata de saison compris).
      .map((p) => { const { isActive: _isActive, ...rest } = p; return { ...rest, priceNow: priceNow(p, now) }; });
    return { plans, packages, onlinePurchase };
  }

  /** Crée l'achat (Subscription ou MemberPackage + Payment ONLINE) depuis un PaymentIntent réussi.
   *  Idempotent par stripePaymentIntentId — appelé par le client ET le webhook. */
  async fulfillPaidIntent(meta: OfferIntentMeta, stripePaymentIntentId: string, amountCents: number) {
    const userId = meta.offerUserId;
    const clubId = meta.clubId;
    if (!userId || !clubId || (!meta.offerPlanId && !meta.offerPackageTemplateId)) throw new Error('VALIDATION_ERROR');
    return serializableTx(async (tx) => {
      const existing = await tx.payment.findFirst({ where: { stripePaymentIntentId }, select: { id: true } });
      if (existing) return null; // déjà traité (client OU webhook)
      const amount = new Prisma.Decimal(amountCents).div(100);

      if (meta.offerPlanId) {
        const plan = await tx.subscriptionPlan.findUnique({ where: { id: meta.offerPlanId } });
        if (!plan || plan.clubId !== clubId || !plan.isActive) throw new Error('OFFER_NOT_FOUND');
        const receiptNo = await PackageService.nextReceiptNo(tx, clubId);
        // Même fenêtre et mêmes snapshots que la vente en caisse : la construction est
        // partagée (SubscriptionService.periodCreateData), pas recopiée.
        const { startedAt, expiresAt } = computeWindow(plan, new Date());
        const sub = await tx.subscription.create({
          data: SubscriptionService.periodCreateData({ clubId, userId, plan, startedAt, expiresAt }),
        });
        await tx.payment.create({
          data: {
            clubId, subscriptionId: sub.id, amount, method: 'ONLINE', status: 'CAPTURED',
            stripePaymentIntentId, receiptNo, note: `Vente abonnement ${plan.name} — 1re mensualité (en ligne)`,
            ...(meta.offerCgvAcceptedAt ? { cgvAcceptedAt: new Date(meta.offerCgvAcceptedAt) } : {}),
            ...(meta.offerCgvRevisionId ? { cgvRevisionId: meta.offerCgvRevisionId } : {}),
          },
        });
        return { kind: 'plan' as const, id: sub.id };
      }

      const tpl = await tx.packageTemplate.findUnique({ where: { id: meta.offerPackageTemplateId! } });
      if (!tpl || tpl.clubId !== clubId || !tpl.isActive) throw new Error('OFFER_NOT_FOUND');
      const receiptNo = await PackageService.nextReceiptNo(tx, clubId);
      const expiresAt = tpl.validityDays ? new Date(Date.now() + tpl.validityDays * 86_400_000) : null;
      const pkg = await tx.memberPackage.create({
        data: {
          clubId, userId, templateId: tpl.id, kind: tpl.kind,
          creditsTotal: tpl.kind === 'ENTRIES' ? tpl.entriesCount : null,
          creditsRemaining: tpl.kind === 'ENTRIES' ? tpl.entriesCount : null,
          amountTotal: tpl.kind === 'WALLET' ? tpl.walletAmount : null,
          amountRemaining: tpl.kind === 'WALLET' ? tpl.walletAmount : null,
          expiresAt,
        },
      });
      await tx.payment.create({
        data: {
          clubId, memberPackageId: pkg.id, amount, method: 'ONLINE', status: 'CAPTURED',
          stripePaymentIntentId, receiptNo, note: `Vente ${tpl.name} (en ligne)`,
          ...(meta.offerCgvAcceptedAt ? { cgvAcceptedAt: new Date(meta.offerCgvAcceptedAt) } : {}),
          ...(meta.offerCgvRevisionId ? { cgvRevisionId: meta.offerCgvRevisionId } : {}),
        },
      });
      return { kind: 'package' as const, id: pkg.id };
    }, { timeout: 10_000 });
  }

  /** Confirmation côté client : vérifie le PaymentIntent auprès de Stripe puis délègue. */
  async confirmFromClient(slug: string, userId: string, stripePaymentIntentId: string) {
    const club = await prisma.club.findUnique({ where: { slug }, select: { id: true, status: true, stripeAccountId: true } });
    if (!club || club.status !== 'ACTIVE' || !club.stripeAccountId) throw new Error('CLUB_NOT_FOUND');
    const pi = await new StripeService().retrievePaymentIntent(stripePaymentIntentId, club.stripeAccountId);
    if (!pi || pi.status !== 'succeeded') throw new Error('NOT_PAYABLE');
    const meta = (pi.metadata ?? {}) as OfferIntentMeta;
    if (meta.offerUserId !== userId || meta.clubId !== club.id) throw new Error('UNAUTHORIZED');
    await this.fulfillPaidIntent(meta, pi.id, pi.amount);
    return { ok: true };
  }
}
