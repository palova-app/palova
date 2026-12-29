/**
 * Forme minimale d'un plan pour les calculs temporels (le vrai modèle en a davantage).
 * Fenêtre fixe seulement si les DEUX bornes sont posées : une borne unique (config
 * invalide, rejetée en amont) retombe volontairement en fenêtre glissante.
 */
export interface PeriodShape {
  periodMonths: number;
  fixedStartAt: Date | null;
  fixedEndAt: Date | null;
  /** Saison entamée : `false` = prix plein ; absent ou `true` = au prorata (défaut historique). */
  prorate?: boolean;
}

export interface Window {
  startedAt: Date;
  expiresAt: Date;
}

/**
 * Ajoute des mois sans muter l'entrée, en bornant au dernier jour du mois cible :
 * 31 janvier + 1 mois -> 28 (ou 29) février, jamais le 3 mars. setMonth() seul reporterait
 * ce débordement de jour sur le mois suivant. Arithmétique en heure locale
 * (getMonth/setMonth), comme le reste du dépôt.
 */
export function addMonths(d: Date, months: number): Date {
  const day = d.getDate();
  const out = new Date(d.getTime());
  out.setDate(1); // neutralise le débordement de jour pendant le changement de mois
  out.setMonth(out.getMonth() + months);
  const lastDayOfTargetMonth = new Date(out.getFullYear(), out.getMonth() + 1, 0).getDate();
  out.setDate(Math.min(day, lastDayOfTargetMonth));
  return out;
}

/**
 * Fenêtre de droits ouverte par un achat. Suppose une offre vendable : `planSellability`
 * a déjà tranché en amont, donc aucun garde runtime ici sur `startedAt <= expiresAt`
 * (dupliquer ce garde reviendrait à dupliquer celui de l'appelant).
 */
export function computeWindow(plan: PeriodShape, purchasedAt: Date): Window {
  if (plan.fixedStartAt && plan.fixedEndAt) {
    const startedAt = purchasedAt > plan.fixedStartAt ? purchasedAt : plan.fixedStartAt;
    return { startedAt, expiresAt: plan.fixedEndAt };
  }
  return { startedAt: purchasedAt, expiresAt: addMonths(purchasedAt, plan.periodMonths) };
}

/**
 * Prochain anniversaire mensuel de `anchorSource` strictement après `now` — sert à caler le
 * cycle de facturation d'une saison sur le jour du mois de son ouverture.
 *
 * Chaque candidat est recalculé DEPUIS la source (`addMonths(source, n)`) et non par ajouts
 * successifs : cumuler +1 mois sur une date déjà rognée par un mois court (30 juin pour une
 * ouverture le 31) ferait perdre définitivement le jour d'origine.
 */
export function nextAnchorAfter(anchorSource: Date, now: Date): Date {
  let months = 0;
  let out = anchorSource;
  while (out <= now) {
    months += 1;
    out = addMonths(anchorSource, months);
  }
  return out;
}

/** Sous ce reste à payer, une offre de saison n'est plus vendable (Stripe refuse < 0,50 €). */
export const MIN_SELLABLE_CENTS = 100;

/**
 * Prix ramené au temps restant sur une fenêtre fixe. Le calcul se fait EN CENTIMES et
 * s'arrondit une seule fois : proratiser des euros flottants puis convertir introduit
 * un centime d'écart sur certaines dates.
 */
export function proratedPriceCents(plan: PeriodShape, fullPriceCents: number, now: Date): number {
  if (!plan.fixedStartAt || !plan.fixedEndAt) return fullPriceCents;
  // Le club a choisi le prix plein : même achetée tard, la saison se paie entière.
  if (plan.prorate === false) return fullPriceCents;
  if (now <= plan.fixedStartAt) return fullPriceCents;
  const total = plan.fixedEndAt.getTime() - plan.fixedStartAt.getTime();
  const left = plan.fixedEndAt.getTime() - now.getTime();
  // total <= 0 est inatteignable ici : now > fixedStartAt (retour ci-dessus), donc si
  // fixedEndAt <= fixedStartAt alors fixedEndAt < now et left <= 0 l'attrape déjà.
  if (left <= 0) return 0;
  return Math.round((fullPriceCents * left) / total);
}

export type BillingMode = 'ONE_OFF' | 'RECURRING';
export type SaleChannel = 'ONLINE' | 'COUNTER';
export type UnsellableReason =
  | 'INACTIVE' | 'SALE_NOT_OPEN' | 'SALE_CLOSED' | 'SEASON_OVER'
  | 'BELOW_MIN_PRICE' | 'ONLINE_REQUIRED' | 'ONLINE_ONLY';

export interface SellabilityShape extends PeriodShape {
  isActive: boolean;
  billingMode: BillingMode;
  saleOpensAt: Date | null;
  saleClosesAt: Date | null;
  priceCents: number;
}

/**
 * Construit la forme de vendabilité depuis une ligne de plan. Le prix arrive en Decimal
 * (Prisma) ou en chaîne (payload), d'où la coercition ici plutôt que chez chaque appelant :
 * point d'entrée UNIQUE des trois surfaces de vente (caisse, vitrine, achat en ligne).
 */
export function toSellabilityShape(plan: {
  isActive: boolean; billingMode: BillingMode; periodMonths: number; periodPrice: unknown;
  fixedStartAt: Date | null; fixedEndAt: Date | null;
  saleOpensAt: Date | null; saleClosesAt: Date | null;
  prorateSeason?: boolean;
}): SellabilityShape {
  return {
    isActive: plan.isActive, billingMode: plan.billingMode, periodMonths: plan.periodMonths,
    fixedStartAt: plan.fixedStartAt, fixedEndAt: plan.fixedEndAt,
    prorate: plan.prorateSeason !== false,
    saleOpensAt: plan.saleOpensAt, saleClosesAt: plan.saleClosesAt,
    priceCents: Math.round(Number(plan.periodPrice) * 100),
  };
}

/**
 * Prédicat UNIQUE de vendabilité. Renvoie la raison plutôt qu'un booléen nu : la caisse
 * doit pouvoir expliquer pourquoi une offre a disparu, une disparition muette étant
 * indiscernable d'un bug côté club.
 */
export function planSellability(
  plan: SellabilityShape,
  now: Date,
  ctx: { canSellOnline: boolean; channel: SaleChannel },
): { sellable: boolean; reason: UnsellableReason | null } {
  const no = (reason: UnsellableReason) => ({ sellable: false, reason });

  if (!plan.isActive) return no('INACTIVE');
  if (plan.saleOpensAt && now < plan.saleOpensAt) return no('SALE_NOT_OPEN');
  if (plan.saleClosesAt && now >= plan.saleClosesAt) return no('SALE_CLOSED');

  if (plan.billingMode === 'RECURRING') {
    if (ctx.channel === 'COUNTER') return no('ONLINE_ONLY');
    if (!ctx.canSellOnline) return no('ONLINE_REQUIRED');
  }

  if (plan.fixedStartAt && plan.fixedEndAt) {
    if (now >= plan.fixedEndAt) return no('SEASON_OVER');
    // En reconduit le prorata est fait par Stripe : seul le paiement unique a un plancher.
    if (plan.billingMode === 'ONE_OFF'
        && proratedPriceCents(plan, plan.priceCents, now) < MIN_SELLABLE_CENTS) {
      return no('BELOW_MIN_PRICE');
    }
  }

  return { sellable: true, reason: null };
}

/**
 * Ce que coûte l'offre si on l'achète MAINTENANT, en euros (« 175.97 »). Servi avec chaque
 * plan pour que la caisse et la vitrine annoncent le montant réellement encaissé, et non le
 * prix de catalogue — même calcul que les deux chemins de vente.
 */
export function priceNow(plan: Parameters<typeof toSellabilityShape>[0], now: Date): string {
  const shape = toSellabilityShape(plan);
  return (proratedPriceCents(shape, shape.priceCents, now) / 100).toFixed(2);
}

/**
 * Statuts sous lesquels un abonnement couvre encore, `expiresAt` restant le seul juge de la
 * date. PAST_DUE en fait partie volontairement : la période déjà réglée ne doit pas être
 * coupée dès la première relance Stripe, et elle s'éteint d'elle-même faute de prolongation.
 */
export const COVERING_STATUSES = ['ACTIVE', 'PAST_DUE'] as const;

/** Vrai si ce statut laisse l'abonnement couvrant (la DATE se vérifie à part). */
export function isCoveringStatus(status: string): boolean {
  return (COVERING_STATUSES as readonly string[]).includes(status);
}

/**
 * Instant où la couverture s'éteint : la PLUS PROCHE de `expiresAt` et d'un arrêt programmé.
 *
 * Sans ce rapprochement, un `cancelAt` posé par `scheduleCancel` n'éteint rien sur une offre
 * à paiement unique — le membre continuerait de réserver gratuitement jusqu'au bout de la
 * période déjà réglée, alors qu'il a demandé l'arrêt à une date antérieure.
 */
export function coverageEndsAt(sub: { expiresAt: Date; cancelAt: Date | null }): Date {
  if (sub.cancelAt && sub.cancelAt < sub.expiresAt) return sub.cancelAt;
  return sub.expiresAt;
}

/**
 * Juge UNIQUE de la couverture d'un abonnement à un instant donné : statut ET date.
 * Aucun appelant ne doit comparer `expiresAt` (ni `cancelAt`) à la main.
 */
export function isCovering(
  sub: { status: string; expiresAt: Date; cancelAt: Date | null },
  now: Date,
): boolean {
  return isCoveringStatus(sub.status) && now < coverageEndsAt(sub);
}

/**
 * Miroir SQL de `isCovering`, à étaler dans un `where` Prisma d'abonnements.
 *
 * `cancelAt` nul = aucun arrêt programmé, la ligne reste couvrante : d'où le `OR`, qui ne
 * porte QUE sur cette colonne nullable. Le statut et le filtre temporel `expiresAt` restent
 * des conditions de PREMIER NIVEAU — les glisser dans le `OR` ferait perdre à Prisma les
 * index composites (clubId, userId, status, expiresAt) de ces lectures.
 */
export function coveringWhere(now: Date) {
  return {
    status: { in: [...COVERING_STATUSES] },
    expiresAt: { gt: now },
    OR: [{ cancelAt: null }, { cancelAt: { gt: now } }],
  };
}

/**
 * Délai d'envoi de l'avis de reconduction, en jours. La loi impose « au plus tôt trois mois
 * et au plus tard un mois » avant l'échéance : 60 jours tombe au milieu, ce qui laisse une
 * marge des deux bords si le job ne tourne pas pendant quelques heures.
 */
export const RENEWAL_NOTICE_LEAD_DAYS = 60;

export interface RenewalShape {
  billingMode: BillingMode;
  periodMonths: number;
  commitmentEndsAt: Date | null;
  expiresAt: Date;
}

/**
 * Échéance visée par l'avis de reconduction (art. L215-1) : le « terme de la période
 * autorisant le rejet de la reconduction ».
 *
 * `null` = aucune obligation. C'est le cas d'un abonnement reconduit au mois sans engagement :
 * il est résiliable à tout moment, donc hors du champ de l'article.
 */
export function renewalDeadline(sub: RenewalShape, now: Date): Date | null {
  if (sub.billingMode !== 'RECURRING') return null;
  if (sub.commitmentEndsAt === null && sub.periodMonths <= 1) return null;
  if (sub.commitmentEndsAt && sub.commitmentEndsAt > now) return sub.commitmentEndsAt;
  return sub.expiresAt;
}

/**
 * Date la plus proche à laquelle l'arrêt peut prendre effet.
 *
 * `freeExitSince` l'emporte sur l'engagement : faute d'avis envoyé dans la fenêtre légale,
 * l'abonné peut résilier à tout moment. Afficher la borne malgré tout opposerait un
 * engagement que la loi ne reconnaît plus.
 */
export function cancelFloor(
  sub: { commitmentEndsAt: Date | null; freeExitSince: Date | null },
  now: Date,
): Date {
  if (sub.freeExitSince) return now;
  if (sub.commitmentEndsAt && sub.commitmentEndsAt > now) return sub.commitmentEndsAt;
  return now;
}

/**
 * Ce qu'un abonnement rapporte PAR MOIS.
 *
 * ⚠️ Le prix figé est celui d'une PÉRIODE (1 à 12 mois) : il faut le ramener au mois avant
 * de sommer, sinon une offre annuelle gonfle le chiffre d'un facteur douze.
 *
 * ⚠️ POINT DE PASSAGE UNIQUE. Deux écrans annoncent ce revenu récurrent — « Offres & tarifs »
 * et la Comptabilité. Recopier la formule, c'est se donner deux MRR qui finiront par
 * diverger d'un arrondi, puis d'une règle.
 */
export function monthlyCentsOf(sub: { periodPriceSnapshot: unknown; periodMonths: number }): number {
  return Math.round((Number(sub.periodPriceSnapshot) * 100) / Math.max(1, sub.periodMonths));
}

/**
 * Un abonnement compte-t-il dans le revenu récurrent ?
 *
 * ⚠️ `PAST_DUE` en est EXCLU, délibérément : une facture impayée n'est pas une recette. Ce
 * n'est pas pour autant un verrou d'accès (`COVERING_STATUSES` le garde, la couverture des
 * créneaux dépend de la DATE), et la page le compte à part, nommé — sinon le club croirait
 * avoir perdu des abonnés qu'il a seulement à relancer.
 */
export function countsInRecurringRevenue(
  sub: { status: string; expiresAt: Date; cancelAt?: Date | null },
  now: Date,
): boolean {
  // La résiliation prend effet à sa date, même si le job n'a pas encore changé le statut.
  return sub.status === 'ACTIVE' && sub.expiresAt.getTime() > now.getTime()
    && (sub.cancelAt == null || sub.cancelAt.getTime() > now.getTime());
}
