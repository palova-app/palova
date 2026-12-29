import type { PrismaClient, Prisma } from '@prisma/client';

/**
 * Heures creuses par défaut des clubs de démo : journée en semaine (lun-ven 8h→17h),
 * plein tarif le soir et le week-end. SANS cette config, un abonnement « heures creuses »
 * (offPeakOnly) ne couvre AUCUN créneau — la couverture auto par abonnement (Caisse/Planning)
 * reste alors muette. Format = plages par weekday Luxon (1=lundi..7=dimanche), cf.
 * pricing.OffPeakHours. Partagé par seed.ts et seed-demo.ts.
 */
export const DEFAULT_OFF_PEAK_HOURS: Prisma.InputJsonValue = {
  1: [{ start: 8, end: 17 }],
  2: [{ start: 8, end: 17 }],
  3: [{ start: 8, end: 17 }],
  4: [{ start: 8, end: 17 }],
  5: [{ start: 8, end: 17 }],
};

/**
 * Offres prépayées « carte digitale » créées par défaut sur chaque club de test.
 *
 * Modèle = porte-monnaie (WALLET) : le joueur paie `price` € et reçoit
 * `walletAmount` crédits (1 crédit = 1 €), qu'il dépense au prix du créneau
 * lors de la réservation. La remise est implicite (price < walletAmount).
 *
 * `sportKeys` classe l'offre par sport (groupage/couleur du Club-house et de
 * l'admin) ; [] = « Tous sports ». Le type de terrain et la plage d'heures
 * restent, eux, implicites dans le NOM de l'offre (« Carte Padel… »).
 *
 * Partagé par seed.ts et seed-demo.ts — y ajouter une offre la propage partout.
 */
export const DEFAULT_PACKAGE_OFFERS: Array<{
  name: string; sportKeys: string[]; price: number; walletAmount: number; validityDays: number;
}> = [
  // Padel — partie de 1h30, plein tarif ≈ 13 € la partie.
  { name: 'Carte Padel 10 parties',  sportKeys: ['padel'],  price: 117, walletAmount: 130, validityDays: 180 }, // -10 %, valable 6 mois
  { name: 'Carte Padel 25 parties',  sportKeys: ['padel'],  price: 276, walletAmount: 325, validityDays: 365 }, // -15 %, valable 12 mois
  // Squash — partie de 45 min, plein tarif ≈ 9 € la partie.
  { name: 'Carte Squash 10 parties', sportKeys: ['squash'], price: 80,  walletAmount: 90,  validityDays: 180 }, // -11 %, valable 6 mois
  { name: 'Carte Squash 25 parties', sportKeys: ['squash'], price: 187, walletAmount: 225, validityDays: 365 }, // -17 %, valable 12 mois
];

/**
 * Ne garde que les offres portant sur un sport que le club ouvre RÉELLEMENT.
 *
 * ⚠️ Le catalogue par défaut couvre padel ET squash — il a été écrit pour le club de dev, qui
 * a les deux. Servi tel quel à une démonstration de prospect montée sur ses seuls terrains de
 * padel, il mettait « Abonnement Squash — heures creuses » en tête du Club-house d'un club de
 * padel : la première chose que le gérant démarché voit est une offre qu'il ne vend pas.
 * Constaté en recette le 2026-08-10 sur une démo fraîche.
 *
 * Ne fait que CHOISIR ce qu'on sème : c'est `retireOffresHorsSports`, plus bas, qui retire de
 * la vente ce qui traîne encore d'un sport que le club n'ouvre pas.
 */
async function onlyClubSports<T extends { sportKeys: string[] }>(
  prisma: PrismaClient, clubId: string, catalogue: T[],
): Promise<T[]> {
  const keys = await clubSportKeys(prisma, clubId);
  return catalogue.filter((o) => o.sportKeys.some((k) => keys.includes(k)));
}

/** Les sports que ce club ouvre réellement. */
async function clubSportKeys(prisma: PrismaClient, clubId: string): Promise<string[]> {
  const rows = await prisma.clubSport.findMany({
    where: { clubId }, select: { sport: { select: { key: true } } },
  });
  return rows.map((r) => r.sport.key);
}

/**
 * Retire de la VENTE les offres du club qui ne portent sur aucun de ses sports.
 *
 * ⚠️ Le filtre à la création ne suffisait pas : il empêche d'en poser de nouvelles, il ne touche
 * pas à celles qui existent déjà. Le club vitrine, semé avant ce filtre, gardait « Abonnement
 * Squash — heures creuses » en tête de son Club-house et de `/offres` alors qu'il n'a que des
 * terrains de padel — la première chose que voit le gérant démarché. Un vrai club qui ferme un
 * sport était dans le même cas, et rien ne le lui disait.
 *
 * ⚠️ On DÉSACTIVE, on ne supprime pas : un `MemberPackage` vendu référence son template en
 * `onDelete: Restrict`, et l'historique de vente doit rester lisible.
 *
 * ⚠️ Un club SANS aucun sport ouvert est laissé tranquille : `hasSome: []` ne correspond à rien,
 * donc `NOT` retirerait TOUT le catalogue d'un club dont la fiche sport n'est pas encore remplie.
 */
async function retireOffresHorsSports(
  prisma: PrismaClient, clubId: string, table: 'packageTemplate' | 'subscriptionPlan',
): Promise<void> {
  const keys = await clubSportKeys(prisma, clubId);
  if (keys.length === 0) return;
  // Chaque semeur ne retire que CE qu'il sème : sinon, appeler les deux passe deux fois sur
  // chaque table — inoffensif mais trompeur à la lecture comme au test. Les deux branches sont
  // écrites en toutes lettres : `prisma[table]` fait une union de signatures que TS refuse.
  const where = { clubId, isActive: true, NOT: { sportKeys: { hasSome: keys } } };
  if (table === 'packageTemplate') await prisma.packageTemplate.updateMany({ where, data: { isActive: false } });
  else await prisma.subscriptionPlan.updateMany({ where, data: { isActive: false } });
}

/**
 * Crée (ou remet à jour) les offres prépayées par défaut d'un club.
 * Idempotent et SANS suppression : un MemberPackage vendu référence son template
 * en `onDelete: Restrict`, donc on n'efface jamais — on retrouve par (clubId, name).
 */
export async function seedDefaultOffers(prisma: PrismaClient, clubId: string): Promise<number> {
  await retireOffresHorsSports(prisma, clubId, 'packageTemplate');
  const offers = await onlyClubSports(prisma, clubId, DEFAULT_PACKAGE_OFFERS);
  for (const o of offers) {
    const existing = await prisma.packageTemplate.findFirst({ where: { clubId, name: o.name } });
    if (existing) {
      await prisma.packageTemplate.update({
        where: { id: existing.id },
        data: { sportKeys: o.sportKeys, price: o.price, walletAmount: o.walletAmount, validityDays: o.validityDays, isActive: true },
      });
    } else {
      await prisma.packageTemplate.create({
        data: {
          clubId, kind: 'WALLET', name: o.name, sportKeys: o.sportKeys,
          price: o.price, walletAmount: o.walletAmount, validityDays: o.validityDays,
        },
      });
    }
  }
  return offers.length;
}

/**
 * Saison de démonstration ancrée sur le mois courant plutôt que sur des dates en dur : une
 * saison figée dans le seed cesserait d'être vendable au bout d'un an, et le prorata ne se
 * verrait plus. Démarrer au 1er du mois en cours place l'achat EN COURS de saison, ce qui
 * est précisément le cas qu'on veut pouvoir essayer à la main.
 */
const seasonStart = (() => { const d = new Date(); d.setUTCDate(1); d.setUTCHours(0, 0, 0, 0); return d; })();
const seasonEnd = (() => { const d = new Date(seasonStart); d.setUTCMonth(d.getUTCMonth() + 10); return d; })();
const seasonSaleCloses = (() => { const d = new Date(seasonStart); d.setUTCMonth(d.getUTCMonth() + 8); return d; })();

/** Plans d'abonnement créés par défaut sur chaque club de test. */
export const DEFAULT_SUBSCRIPTION_PLANS: Array<{
  name: string; sportKeys: string[]; periodPrice: number; periodMonths: number;
  offPeakOnly: boolean; benefit: 'INCLUDED' | 'DISCOUNT';
  billingMode?: 'ONE_OFF' | 'RECURRING'; commitmentMonths?: number;
  fixedStartAt?: Date; fixedEndAt?: Date; saleOpensAt?: Date; saleClosesAt?: Date;
}> = [
  // ⚠️ Prix d'une ANNÉE, payée en une fois : affichés « 69,00 € / 12 mois », les anciens montants
  // (69 / 59 / 89 €) se lisaient comme une année entière à 69 € — invraisemblable sur une démo
  // (audit du 2026-12-02). Calés sous le mensuel avec engagement (39 € × 12 = 468 €).
  // Paiement unique d'une période de 12 mois, sans engagement (l'engagement ne vaut que
  // face à une reconduction) — traduction fidèle des anciens plans « 12 mois de validité ».
  { name: 'Abonnement Padel — heures creuses',  sportKeys: ['padel'],  periodPrice: 349, periodMonths: 12, offPeakOnly: true, benefit: 'INCLUDED' },
  { name: 'Abonnement Squash — heures creuses', sportKeys: ['squash'], periodPrice: 299, periodMonths: 12, offPeakOnly: true, benefit: 'INCLUDED' },
  // Toutes heures : le compte de démo test@palova.fr y est abonné, pour que la couverture
  // automatique par abonnement (Caisse/Planning) soit visible sur n'importe quel créneau —
  // les plans « heures creuses » ne couvrent rien tant que le club n'a pas configuré de plages creuses.
  { name: 'Abonnement Padel — illimité',        sportKeys: ['padel'],  periodPrice: 449, periodMonths: 12, offPeakOnly: false, benefit: 'INCLUDED' },
  // Saison à dates fixes, payée en une fois : achetée en cours de route elle est facturée
  // au PRORATA du temps restant, et expire à la date de fin quelle que soit la date d'achat.
  {
    // Pas de mois dans le nom : les dates s'ancrent sur le mois courant, un libellé
    // « de septembre à juin » mentirait onze mois sur douze.
    name: 'Saison Padel — 10 mois à dates fixes', sportKeys: ['padel'], periodPrice: 390, periodMonths: 10,
    offPeakOnly: false, benefit: 'INCLUDED',
    fixedStartAt: seasonStart, fixedEndAt: seasonEnd, saleClosesAt: seasonSaleCloses,
  },
  // Reconduction automatique prélevée par Stripe, avec engagement : souscription EN LIGNE
  // uniquement (elle n'apparaît pas en caisse), et c'est la seule des offres de démo qui
  // déclenche l'avis de reconduction de la loi Chatel.
  {
    name: 'Padel mensuel — engagement 12 mois', sportKeys: ['padel'], periodPrice: 39, periodMonths: 1,
    offPeakOnly: false, benefit: 'INCLUDED',
    billingMode: 'RECURRING', commitmentMonths: 12,
  },
];

/** Crée (ou met à jour) les plans d'abonnement par défaut d'un club. Idempotent, sans suppression. */
export async function seedDefaultSubscriptionPlans(prisma: PrismaClient, clubId: string): Promise<number> {
  await retireOffresHorsSports(prisma, clubId, 'subscriptionPlan');
  const plans = await onlyClubSports(prisma, clubId, DEFAULT_SUBSCRIPTION_PLANS);
  for (const p of plans) {
    // L'engagement n'a de sens que face à une reconduction : en paiement unique la période
    // est réglée d'avance. La validation du service le refuserait de toute façon.
    const billingMode = p.billingMode ?? 'ONE_OFF';
    const shape = {
      sportKeys: p.sportKeys, billingMode, periodPrice: p.periodPrice, periodMonths: p.periodMonths,
      commitmentMonths: billingMode === 'RECURRING' ? (p.commitmentMonths ?? 0) : 0,
      fixedStartAt: p.fixedStartAt ?? null, fixedEndAt: p.fixedEndAt ?? null,
      saleOpensAt: p.saleOpensAt ?? null, saleClosesAt: p.saleClosesAt ?? null,
      offPeakOnly: p.offPeakOnly, benefit: p.benefit,
    };
    const existing = await prisma.subscriptionPlan.findFirst({ where: { clubId, name: p.name } });
    if (existing) {
      await prisma.subscriptionPlan.update({ where: { id: existing.id }, data: { ...shape, isActive: true } });
    } else {
      await prisma.subscriptionPlan.create({ data: { clubId, name: p.name, ...shape } });
    }
  }
  return plans.length;
}
