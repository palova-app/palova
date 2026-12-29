import fs from 'fs';
import path from 'path';
import { Prisma, PaymentMethod, SubscriptionBenefit, BillingMode } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { PackageService } from '../caisse/package.service';
import { settleAcceptedPreRegistration } from '../caisse/preRegistration.service';
import { releaseCoverageFrom } from './subscriptionCoverage';
import { OFFERS_DIR } from '../../utils/uploads';
import { serializableTx } from '../../db/serializable';
import { addMonths, cancelFloor, computeWindow, coveringWhere, proratedPriceCents, planSellability, priceNow, toSellabilityShape, countsInRecurringRevenue } from './subscriptionPeriod';
import { subscriptionKpis } from './subscriptionKpis';
import { StripeService } from '../caisse/stripe.service';

/** Méthodes acceptées pour encaisser la VENTE d'un abonnement (1re mensualité). */
const SALE_METHODS = ['CASH', 'CARD', 'TRANSFER', 'VOUCHER', 'OTHER', 'CHEQUE', 'CLUB'] as const;

/** Supprime le fichier d'image uploadé d'un plan (best-effort, jamais bloquant). */
function deleteUploadedPlanImage(imageUrl: string | null | undefined): void {
  if (imageUrl?.startsWith('/uploads/offers/')) {
    fs.promises.unlink(path.join(OFFERS_DIR, path.basename(imageUrl))).catch(() => {});
  }
}

type PlanBody = {
  name?: string; description?: string | null; imageUrl?: string | null; sportKeys?: string[];
  periodPrice?: number; periodMonths?: number; commitmentMonths?: number;
  billingMode?: string;
  fixedStartAt?: string | Date | null; fixedEndAt?: string | Date | null;
  saleOpensAt?: string | Date | null;  saleClosesAt?: string | Date | null;
  offPeakOnly?: boolean; benefit?: string; discountPercent?: number | null;
  dailyCap?: number | null; weeklyCap?: number | null;
  /** Vendu sur demande acceptée par le club (pré-inscription), payé au comptoir. */
  preRegistration?: boolean;
  prorateSeason?: boolean;
};

/** Champs d'un plan qui pilotent la fenêtre, le prorata et la vendabilité. */
type PlanShape = {
  isActive: boolean; billingMode: BillingMode; periodPrice: Prisma.Decimal;
  periodMonths: number; commitmentMonths: number;
  fixedStartAt: Date | null; fixedEndAt: Date | null;
  saleOpensAt: Date | null; saleClosesAt: Date | null;
};

/** Champs du plan figés dans l'abonnement au moment de la vente. */
export type PlanSnapshot = {
  id: string; periodPrice: Prisma.Decimal; billingMode: BillingMode;
  periodMonths: number; commitmentMonths: number;
  sportKeys: string[]; offPeakOnly: boolean; benefit: SubscriptionBenefit;
  discountPercent: number | null; dailyCap: number | null; weeklyCap: number | null;
};

/** Normalise une date d'entrée (ISO ou Date) ; undefined reste undefined, null reste null. */
function toDate(v: string | Date | null | undefined): Date | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  const d = v instanceof Date ? v : new Date(v);
  if (isNaN(d.getTime())) throw new Error('VALIDATION_ERROR');
  return d;
}

export class SubscriptionService {
  /** Valide un corps de plan (création/màj). Lève VALIDATION_ERROR. */
  private async validatePlan(body: PlanBody): Promise<void> {
    const {
      name, sportKeys, periodPrice, periodMonths, commitmentMonths, billingMode,
      fixedStartAt, fixedEndAt, saleOpensAt, saleClosesAt,
      benefit, discountPercent, dailyCap, weeklyCap,
    } = body;
    if (!name?.trim())                                                   throw new Error('VALIDATION_ERROR');
    if (!Array.isArray(sportKeys) || sportKeys.length === 0)             throw new Error('VALIDATION_ERROR');
    const known = await prisma.sport.findMany({ where: { key: { in: sportKeys } }, select: { key: true } });
    const knownKeys = new Set(known.map(s => s.key));
    if (!sportKeys.every(k => knownKeys.has(k)))                        throw new Error('VALIDATION_ERROR');
    if (typeof periodPrice !== 'number' || isNaN(periodPrice) || periodPrice <= 0) throw new Error('VALIDATION_ERROR');
    if (!Number.isInteger(periodMonths) || (periodMonths as number) < 1)           throw new Error('VALIDATION_ERROR');
    if (billingMode !== 'ONE_OFF' && billingMode !== 'RECURRING')                  throw new Error('VALIDATION_ERROR');
    // Une pré-inscription se paie AU COMPTOIR, or un plan reconduit ne se vend qu'en ligne.
    if (body.preRegistration === true && billingMode === 'RECURRING')             throw new Error('VALIDATION_ERROR');

    const commit = commitmentMonths ?? 0;
    if (!Number.isInteger(commit) || commit < 0)                                   throw new Error('VALIDATION_ERROR');
    // L'engagement n'a de sens que face à une reconduction : en paiement unique la
    // période est réglée d'avance, il n'y a aucune résiliation à empêcher.
    if (billingMode === 'ONE_OFF' && commit > 0)                                   throw new Error('VALIDATION_ERROR');

    const start = toDate(fixedStartAt) ?? null;
    const end   = toDate(fixedEndAt) ?? null;
    if ((start === null) !== (end === null))                                       throw new Error('VALIDATION_ERROR');
    if (start && end && end <= start)                                              throw new Error('VALIDATION_ERROR');
    // Une saison reconduite doit contenir au moins une période entière, sinon la
    // première échéance déborde déjà de la fin de saison.
    if (start && end && billingMode === 'RECURRING'
        && addMonths(start, periodMonths as number) > end)                         throw new Error('VALIDATION_ERROR');

    const opens  = toDate(saleOpensAt) ?? null;
    const closes = toDate(saleClosesAt) ?? null;
    if (opens && closes && closes <= opens)                                        throw new Error('VALIDATION_ERROR');

    if (benefit !== 'INCLUDED' && benefit !== 'DISCOUNT')                throw new Error('VALIDATION_ERROR');
    if (benefit === 'DISCOUNT' && (!Number.isInteger(discountPercent) || (discountPercent as number) < 1 || (discountPercent as number) > 100))
                                                                        throw new Error('VALIDATION_ERROR');
    for (const cap of [dailyCap, weeklyCap]) {
      if (cap != null && (!Number.isInteger(cap) || cap < 1))           throw new Error('VALIDATION_ERROR');
    }
  }

  async listPlans(clubId: string) {
    const plans = await prisma.subscriptionPlan.findMany({ where: { clubId }, orderBy: { createdAt: 'asc' } });
    // Le montant qu'encaissera la caisse AUJOURD'HUI (prorata de saison compris) : sans lui,
    // le comptoir annonce 190 € et encaisse 175,97 € sans que rien ne l'ait prévenu.
    const now = new Date();
    return plans.map((p) => ({ ...p, priceNow: priceNow(p, now),
      counterSellable: planSellability(toSellabilityShape(p), now, { canSellOnline: false, channel: 'COUNTER' }).sellable,
    }));
  }

  async createPlan(clubId: string, body: PlanBody) {
    await this.validatePlan(body);
    return prisma.subscriptionPlan.create({
      data: {
        clubId,
        name: body.name!.trim(),
        description: body.description?.trim() || null,
        sportKeys: body.sportKeys!,
        billingMode: body.billingMode as BillingMode,
        periodPrice: new Prisma.Decimal(body.periodPrice!),
        periodMonths: body.periodMonths!,
        commitmentMonths: body.commitmentMonths ?? 0,
        fixedStartAt: toDate(body.fixedStartAt) ?? null,
        fixedEndAt: toDate(body.fixedEndAt) ?? null,
        saleOpensAt: toDate(body.saleOpensAt) ?? null,
        saleClosesAt: toDate(body.saleClosesAt) ?? null,
        offPeakOnly: body.offPeakOnly ?? true,
        benefit: body.benefit as SubscriptionBenefit,
        discountPercent: body.benefit === 'DISCOUNT' ? body.discountPercent! : null,
        dailyCap: body.dailyCap ?? null,
        weeklyCap: body.weeklyCap ?? null,
        preRegistration: body.preRegistration === true,
        prorateSeason: body.prorateSeason !== false,
      },
    });
  }

  async updatePlan(id: string, clubId: string, body: PlanBody & { isActive?: boolean }) {
    const existing = await prisma.subscriptionPlan.findUnique({ where: { id } });
    if (!existing || existing.clubId !== clubId) throw new Error('PLAN_NOT_FOUND');

    // Revalide sur l'état fusionné (les champs omis gardent l'existant).
    const merged: PlanBody = {
      name: body.name ?? existing.name,
      sportKeys: body.sportKeys ?? existing.sportKeys,
      periodPrice: body.periodPrice ?? Number(existing.periodPrice),
      periodMonths: body.periodMonths ?? existing.periodMonths,
      commitmentMonths: body.commitmentMonths ?? existing.commitmentMonths,
      billingMode: body.billingMode ?? existing.billingMode,
      fixedStartAt: body.fixedStartAt !== undefined ? body.fixedStartAt : existing.fixedStartAt,
      fixedEndAt:   body.fixedEndAt   !== undefined ? body.fixedEndAt   : existing.fixedEndAt,
      saleOpensAt:  body.saleOpensAt  !== undefined ? body.saleOpensAt  : existing.saleOpensAt,
      saleClosesAt: body.saleClosesAt !== undefined ? body.saleClosesAt : existing.saleClosesAt,
      benefit: body.benefit ?? existing.benefit,
      discountPercent: body.discountPercent !== undefined ? body.discountPercent : existing.discountPercent,
      dailyCap: body.dailyCap !== undefined ? body.dailyCap : existing.dailyCap,
      weeklyCap: body.weeklyCap !== undefined ? body.weeklyCap : existing.weeklyCap,
      preRegistration: body.preRegistration ?? existing.preRegistration,
    };
    await this.validatePlan(merged);

    const data: Prisma.SubscriptionPlanUpdateInput = {};
    if (body.name !== undefined)             data.name = body.name.trim();
    if (body.description !== undefined)      data.description = body.description?.trim() || null;
    if (body.imageUrl !== undefined) {
      const next = body.imageUrl?.trim() || null;
      if (next !== existing.imageUrl) deleteUploadedPlanImage(existing.imageUrl);
      data.imageUrl = next;
    }
    if (body.sportKeys !== undefined)        data.sportKeys = body.sportKeys;
    if (body.billingMode !== undefined)      data.billingMode = body.billingMode as BillingMode;
    if (body.periodPrice !== undefined)      data.periodPrice = new Prisma.Decimal(body.periodPrice);
    if (body.periodMonths !== undefined)     data.periodMonths = body.periodMonths;
    if (body.commitmentMonths !== undefined) data.commitmentMonths = body.commitmentMonths;
    if (body.fixedStartAt !== undefined)     data.fixedStartAt = toDate(body.fixedStartAt) ?? null;
    if (body.fixedEndAt !== undefined)       data.fixedEndAt = toDate(body.fixedEndAt) ?? null;
    if (body.saleOpensAt !== undefined)      data.saleOpensAt = toDate(body.saleOpensAt) ?? null;
    if (body.saleClosesAt !== undefined)     data.saleClosesAt = toDate(body.saleClosesAt) ?? null;
    if (body.offPeakOnly !== undefined)      data.offPeakOnly = body.offPeakOnly;
    if (body.benefit !== undefined)          data.benefit = body.benefit as SubscriptionBenefit;
    if (body.benefit !== undefined || body.discountPercent !== undefined) {
      data.discountPercent = merged.benefit === 'DISCOUNT' ? (merged.discountPercent ?? null) : null;
    }
    if (body.dailyCap !== undefined)         data.dailyCap = body.dailyCap;
    if (body.weeklyCap !== undefined)        data.weeklyCap = body.weeklyCap;
    if (body.isActive !== undefined)         data.isActive = body.isActive;
    if (body.preRegistration !== undefined)  data.preRegistration = body.preRegistration;
    if (typeof body.prorateSeason === 'boolean') data.prorateSeason = body.prorateSeason;

    return prisma.subscriptionPlan.update({ where: { id }, data });
  }

  /** Pose l'URL du fichier uploadé sur le plan (supprime l'ancien fichier). */
  async setImage(id: string, clubId: string, imageUrl: string) {
    const plan = await prisma.subscriptionPlan.findUnique({ where: { id } });
    if (!plan || plan.clubId !== clubId) throw new Error('PLAN_NOT_FOUND');
    deleteUploadedPlanImage(plan.imageUrl);
    return prisma.subscriptionPlan.update({ where: { id }, data: { imageUrl } });
  }

  /** Valide/normalise le moyen d'une VENTE d'abonnement (whitelist SALE_METHODS ; VOUCHER ⇒ réf.). */
  private buildSaleMethod(body: { method?: string; voucherRef?: string }): PaymentMethod {
    const method = (SALE_METHODS.includes(body.method as typeof SALE_METHODS[number]) ? body.method : 'CASH') as PaymentMethod;
    if (method === 'VOUCHER' && !body.voucherRef?.trim()) throw new Error('VALIDATION_ERROR');
    return method;
  }

  /**
   * Vente d'une période au comptoir : vendabilité, fenêtre et prorata en une seule décision.
   * Toutes les règles vivent dans `subscriptionPeriod.ts` : ce service les APPELLE, il ne
   * les réimplémente jamais.
   */
  private prepareCounterSale(plan: PlanShape, now: Date) {
    // canSellOnline n'entre pas en jeu au comptoir : le reconduit y est refusé d'office.
    const shape = toSellabilityShape(plan);
    const { sellable } = planSellability(shape, now, { canSellOnline: false, channel: 'COUNTER' });
    if (!sellable) throw new Error('PLAN_NOT_SELLABLE');
    const { startedAt, expiresAt } = computeWindow(shape, now);
    const amount = new Prisma.Decimal(proratedPriceCents(shape, shape.priceCents, now)).div(100);
    return { startedAt, expiresAt, amount };
  }

  /**
   * Données de création d'une période — SOURCE UNIQUE des snapshots, partagée par la vente
   * au comptoir (`createPeriodTx`), l'achat en ligne (`OfferService.fulfillPaidIntent`) et la
   * souscription reconduite (`SubscriptionBillingService.subscribe`).
   * Deux constructeurs de Subscription séparés finiraient par diverger pour de bon.
   *
   * Le type de retour resserre `commitmentEndsAt` (que Prisma déclare `Date | string | null`)
   * pour que l'appelant puisse RELIRE la fin d'engagement décidée ici — dont dépend
   * `renewalDeadline` — au lieu de recalculer la même règle de son côté.
   */
  static periodCreateData(args: {
    clubId: string; userId: string; plan: PlanSnapshot; startedAt: Date; expiresAt: Date;
  }): Prisma.SubscriptionUncheckedCreateInput & { commitmentEndsAt: Date | null } {
    const { clubId, userId, plan, startedAt, expiresAt } = args;
    return {
      clubId, userId, planId: plan.id, status: 'ACTIVE', startedAt, expiresAt,
      // Le tarif figé reste le PLEIN tarif de la période : le prorata ne concerne que
      // l'encaissement d'entrée, pas le prix de référence du membre.
      periodPriceSnapshot: plan.periodPrice,
      billingMode: plan.billingMode, periodMonths: plan.periodMonths,
      commitmentEndsAt: plan.commitmentMonths > 0 ? addMonths(startedAt, plan.commitmentMonths) : null,
      sportKeys: plan.sportKeys, offPeakOnly: plan.offPeakOnly, benefit: plan.benefit,
      discountPercent: plan.discountPercent, dailyCap: plan.dailyCap, weeklyCap: plan.weeklyCap,
    };
  }

  /** Crée une période d'abonnement (snapshot du plan) + son paiement, dans une transaction fournie. */
  private async createPeriodTx(
    tx: Prisma.TransactionClient,
    args: {
      clubId: string; userId: string;
      plan: PlanSnapshot & { name: string };
      method: PaymentMethod; body: { payerName?: string; voucherRef?: string; voucherIssuer?: string; createdByUserId?: string };
      startedAt: Date; expiresAt: Date; amount: Prisma.Decimal; note: string;
    },
  ) {
    const { clubId, userId, plan, method, body, startedAt, expiresAt, amount, note } = args;
    const membership = await tx.clubMembership.findUnique({ where: { userId_clubId: { userId, clubId } } });
    if (!membership) throw new Error('MEMBER_NOT_FOUND');
    const sub = await tx.subscription.create({
      data: SubscriptionService.periodCreateData({ clubId, userId, plan, startedAt, expiresAt }),
    });
    const receiptNo = await PackageService.nextReceiptNo(tx, clubId);
    const payment = await tx.payment.create({
      data: {
        clubId, amount, method, subscriptionId: sub.id,
        payerName: body.payerName?.trim() || null, note,
        voucherRef:    method === 'VOUCHER' ? body.voucherRef!.trim() : null,
        voucherIssuer: method === 'VOUCHER' ? body.voucherIssuer?.trim() || null : null,
        voucherStatus: method === 'VOUCHER' ? 'PENDING_REIMBURSEMENT' : null,
        createdByUserId: body.createdByUserId ?? null, receiptNo,
      },
    });
    // ⚠️ Toute période vendue au comptoir solde la pré-inscription acceptée de CE plan — bouton
    // « Encaisser » ou vente faite à la main (sinon la demande resterait « à encaisser »).
    await settleAcceptedPreRegistration(tx, { clubId, userId, planId: plan.id, subscriptionId: sub.id });
    return { subscription: sub, payment };
  }

  async sellSubscription(clubId: string, userId: string, body: {
    planId?: string; method?: string; payerName?: string; note?: string;
    voucherRef?: string; voucherIssuer?: string; createdByUserId?: string;
  }) {
    const plan = await prisma.subscriptionPlan.findUnique({ where: { id: body.planId ?? '' } });
    if (!plan || plan.clubId !== clubId) throw new Error('PLAN_NOT_FOUND');

    const { startedAt, expiresAt, amount } = this.prepareCounterSale(plan, new Date());
    const method = this.buildSaleMethod(body);
    return prisma.$transaction((tx) =>
      this.createPeriodTx(tx, {
        clubId, userId, plan, method, body, startedAt, expiresAt, amount,
        note: method === 'OTHER' && typeof body.note === 'string' ? body.note.trim().slice(0, 200) || `Vente abonnement ${plan.name}` : `Vente abonnement ${plan.name}`,
      }),
    );
  }

  /** Pilotage : KPIs, forfaits (avec compteur d'abonnés actifs), registre complet des abonnements. */
  async overview(clubId: string) {
    const [subs, plans] = await Promise.all([
      prisma.subscription.findMany({
        where: { clubId },
        include: {
          user: { select: { id: true, firstName: true, lastName: true, avatarUrl: true } },
          plan: { select: { name: true } },
        },
        orderBy: { expiresAt: 'asc' },
      }),
      prisma.subscriptionPlan.findMany({ where: { clubId }, orderBy: { createdAt: 'asc' } }),
    ]);
    const now = Date.now();
    // ⚠️ Le juge vit dans `subscriptionPeriod` : la Comptabilité annonce le MÊME revenu
    // récurrent, et deux définitions de « qui compte » finiraient par se contredire d'un écran
    // à l'autre.
    const active = subs.filter((s) => countsInRecurringRevenue(s, new Date(now)));
    const countByPlan = new Map<string, number>();
    for (const s of active) countByPlan.set(s.planId, (countByPlan.get(s.planId) ?? 0) + 1);
    return {
      // ⚠️ Point de passage UNIQUE, partagé avec le tableau de bord ET la Comptabilité : un
      // MRR recalculé de part et d'autre dériverait au premier changement de mode de
      // facturation, et le club lirait deux valeurs de ce que pèsent ses abonnés. Le module
      // refait lui-même le filtre « actif » (le même `countsInRecurringRevenue` qu'ici) — on
      // lui passe donc `subs`, pas `active`.
      kpis: subscriptionKpis(subs, new Date(now)),
      plans: plans.map((p) => ({
        id: p.id, name: p.name, periodPrice: p.periodPrice.toString(), benefit: p.benefit,
        discountPercent: p.discountPercent, sportKeys: p.sportKeys, isActive: p.isActive,
        activeCount: countByPlan.get(p.id) ?? 0,
        periodMonths: p.periodMonths,
        monthlyRevenueCents: subscriptionKpis(subs.filter((s) => s.planId === p.id), new Date(now)).monthlyRevenueCents,
      })),
      subscribers: subs.map((s) => ({
        id: s.id, user: s.user, planId: s.planId, planName: s.plan.name, status: s.status,
        startedAt: s.startedAt.toISOString(), expiresAt: s.expiresAt.toISOString(),
        periodPriceSnapshot: s.periodPriceSnapshot.toString(), sportKeys: s.sportKeys,
        periodMonths: s.periodMonths,
        billingMode: s.billingMode,
        commitmentEndsAt: s.commitmentEndsAt?.toISOString() ?? null,
        cancelAt: s.cancelAt?.toISOString() ?? null,
        freeExitSince: s.freeExitSince?.toISOString() ?? null,
        // Borne d'arrêt calculée par le SERVEUR : la sortie libre (art. L215-1) l'efface,
        // et le client n'a pas à rejouer cette règle — il l'afficherait tôt ou tard de
        // travers, en opposant un engagement que la loi ne reconnaît plus.
        cancelFloor: cancelFloor(s, new Date(now)).toISOString(),
      })),
    };
  }

  /** Renouvellement : prolonge LA MÊME période au tarif snapshot du membre (pas de trou si expiré). */
  async renewSubscription(id: string, clubId: string, body: {
    method?: string; payerName?: string; voucherRef?: string; voucherIssuer?: string; createdByUserId?: string;
  }) {
    const sub = await prisma.subscription.findUnique({
      where: { id },
      include: { plan: { select: { name: true, fixedEndAt: true } } },
    });
    if (!sub || sub.clubId !== clubId) throw new Error('SUBSCRIPTION_NOT_FOUND');
    // PAST_DUE reste encaissable au comptoir (relance Stripe en cours, pas un verrou d'accès) :
    // seul CANCELLED ferme la porte.
    if (sub.status === 'CANCELLED')      throw new Error('SUBSCRIPTION_NOT_RENEWABLE');
    // Le reconduit est prolongé par Stripe à chaque facture ; une saison a une fin imposée.
    if (sub.billingMode === 'RECURRING') throw new Error('SUBSCRIPTION_NOT_RENEWABLE');
    if (sub.plan.fixedEndAt)             throw new Error('SUBSCRIPTION_NOT_RENEWABLE');

    const method = this.buildSaleMethod(body);
    // periodMonths du SNAPSHOT, pas du plan : rallonger l'offre du club ne doit pas rallonger
    // rétroactivement le renouvellement des abonnés déjà en place.
    const newExpiry = addMonths(new Date(Math.max(Date.now(), sub.expiresAt.getTime())), sub.periodMonths);
    return serializableTx(async (tx) => {
      const updated = await tx.subscription.update({ where: { id }, data: { expiresAt: newExpiry } });
      const receiptNo = await PackageService.nextReceiptNo(tx, clubId);
      const payment = await tx.payment.create({
        data: {
          clubId, amount: sub.periodPriceSnapshot, method, subscriptionId: sub.id,
          payerName: body.payerName?.trim() || null,
          note: `Renouvellement abonnement ${sub.plan.name}`,
          voucherRef:    method === 'VOUCHER' ? body.voucherRef!.trim() : null,
          voucherIssuer: method === 'VOUCHER' ? body.voucherIssuer?.trim() || null : null,
          voucherStatus: method === 'VOUCHER' ? 'PENDING_REIMBURSEMENT' : null,
          createdByUserId: body.createdByUserId ?? null, receiptNo,
        },
      });
      return { subscription: updated, payment };
    });
  }

  /** Changement de forfait : résilie l'actuel + vend le nouveau (snapshot, plein tarif, pas de prorata), 1 transaction. */
  async changeSubscription(id: string, clubId: string, body: {
    planId?: string; method?: string; payerName?: string; voucherRef?: string; voucherIssuer?: string; createdByUserId?: string;
  }) {
    const current = await prisma.subscription.findUnique({ where: { id }, select: { id: true, clubId: true, userId: true } });
    if (!current || current.clubId !== clubId) throw new Error('SUBSCRIPTION_NOT_FOUND');
    const plan = await prisma.subscriptionPlan.findUnique({ where: { id: body.planId ?? '' } });
    if (!plan || plan.clubId !== clubId) throw new Error('PLAN_NOT_FOUND');

    // Un changement de forfait EST une vente : mêmes règles de fenêtre, de prorata et de
    // refus du reconduit que sellSubscription — sinon le comptoir aurait une porte dérobée.
    const { startedAt, expiresAt, amount } = this.prepareCounterSale(plan, new Date());
    const method = this.buildSaleMethod(body);
    return serializableTx(async (tx) => {
      await tx.subscription.update({ where: { id }, data: { status: 'CANCELLED' } });
      // L'ancien forfait ne couvre plus les créneaux à venir ; le nouveau les reprendra au balayage.
      await releaseCoverageFrom(tx, [id], new Date());
      return this.createPeriodTx(tx, {
        clubId, userId: current.userId, plan, method, body, startedAt, expiresAt, amount,
        note: `Changement d'abonnement → ${plan.name}`,
      });
    });
  }

  async listMySubscriptionsBySlug(slug: string, userId: string) {
    const club = await prisma.club.findUnique({ where: { slug }, select: { id: true, status: true } });
    if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');
    const subs = await prisma.subscription.findMany({
      // Miroir exact du prédicat de couverture (club.service::listMembers, wallet) : c'est
      // cette liste qui alimente le choix « payer avec mon abonnement » au checkout — la
      // masquer en PAST_DUE rendrait la couverture serveur inatteignable depuis l'écran.
      where: { clubId: club.id, userId, ...coveringWhere(new Date()) },
      orderBy: { startedAt: 'desc' },
      include: { plan: { select: { name: true } } },
    });
    const now = new Date();
    // `cancelFloor` est calculée par le SERVEUR et exposée telle quelle : l'écran d'arrêt
    // affiche cette borne, il ne la recalcule jamais. La sortie libre (art. L215-1) l'a
    // déjà ramenée à l'instant présent si l'avis de reconduction n'est pas parti.
    return subs.map((s) => ({ ...s, cancelFloor: cancelFloor(s, now).toISOString() }));
  }

  async listMemberSubscriptions(clubId: string, userId: string) {
    return prisma.subscription.findMany({
      where: { clubId, userId },
      orderBy: { startedAt: 'desc' },
      include: { plan: { select: { name: true } } },
    });
  }

  /**
   * Programme l'arrêt d'un abonnement. Remplace le CANCELLED immédiat, qui devient le cas
   * exceptionnel : les droits restent ouverts jusqu'à `cancelAt`.
   *
   * `canForce` n'est vrai que pour un OWNER/ADMIN. Le franchissement de l'engagement est
   * alors tracé (qui, et le fait que c'était anticipé) — sauf en sortie libre, où c'est un
   * droit de l'abonné et non un geste du club.
   */
  async scheduleCancel(id: string, clubId: string, args: {
    cancelAt: Date; actorUserId: string; canForce: boolean;
    /** Posé par la route JOUEUR : l'abonnement doit lui appartenir. Absent côté admin,
     *  où le personnel du club agit légitimement sur l'abonnement d'un membre. */
    requireUserId?: string;
  }) {
    const sub = await prisma.subscription.findUnique({ where: { id } });
    if (!sub || sub.clubId !== clubId) throw new Error('SUBSCRIPTION_NOT_FOUND');
    if (sub.status === 'CANCELLED')    throw new Error('SUBSCRIPTION_NOT_FOUND');
    // Même erreur qu'un abonnement inexistant : ne pas révéler l'existence de l'abonnement
    // d'autrui à qui tenterait des identifiants au hasard.
    if (args.requireUserId && sub.userId !== args.requireUserId) throw new Error('SUBSCRIPTION_NOT_FOUND');

    const now = new Date();
    const floor = cancelFloor(sub, now);
    // `floor > now` n'est PAS redondant : sans obligation, `cancelFloor` renvoie l'instant
    // présent, et un `cancelAt` fabriqué côté client quelques secondes plus tôt lui serait
    // antérieur. Sans ce test, « j'arrête maintenant » — le geste le plus courant — passerait
    // pour un forçage réservé aux ADMIN.
    const isEarly = floor > now && args.cancelAt < floor;
    if (isEarly && !args.canForce) throw new Error('COMMITMENT_NOT_ENDED');

    // Effet de bord AVANT l'écriture : si Stripe refuse, rien n'est promis en base (l'inverse
    // laisserait un arrêt affiché côté club que Stripe continuerait d'ignorer).
    if (sub.stripeSubscriptionId) {
      await new StripeService().setSubscriptionCancelAt(clubId, sub.stripeSubscriptionId, args.cancelAt);
    }

    const updated = await prisma.subscription.update({
      where: { id },
      data: { cancelAt: args.cancelAt, cancelIsEarly: isEarly, cancelSetByUserId: args.actorUserId },
    });
    // Les créneaux qui commencent APRÈS la date d'arrêt ne sont plus couverts.
    await releaseCoverageFrom(prisma, [id], args.cancelAt);
    return updated;
  }

  async cancelSubscription(id: string, clubId: string) {
    const sub = await prisma.subscription.findUnique({ where: { id } });
    if (!sub || sub.clubId !== clubId) throw new Error('SUBSCRIPTION_NOT_FOUND');
    const updated = await prisma.subscription.update({ where: { id }, data: { status: 'CANCELLED' } });
    // Arrêt immédiat : ses couvertures des créneaux À VENIR partent avec lui (cf.
    // `releaseCoverageFrom`). Après l'écriture et hors transaction : un échec ici laisse le
    // comportement d'avant (couverture restée), jamais un abonnement faussement actif.
    await releaseCoverageFrom(prisma, [id], new Date());
    return updated;
  }

  /** Décision pure de couverture d'un créneau par un abonnement (snapshot). */
  static coverageFor(
    sub: { sportKeys: string[]; offPeakOnly: boolean; benefit: SubscriptionBenefit; discountPercent: number | null },
    ctx: { sportKey: string; isOffPeak: boolean; dueCents: number },
  ): { covered: boolean; coverCents: number } {
    const covered = sub.sportKeys.includes(ctx.sportKey) && (!sub.offPeakOnly || ctx.isOffPeak);
    if (!covered) return { covered: false, coverCents: 0 };
    const coverCents = sub.benefit === 'INCLUDED'
      ? ctx.dueCents
      : Math.round(ctx.dueCents * (sub.discountPercent ?? 0) / 100);
    return { covered: true, coverCents };
  }
}
