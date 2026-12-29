import { DateTime } from 'luxon';
import { prisma } from '../../db/prisma';
import { resolveWeeklyHours, gridHourBounds, type WeeklyHours } from '../reservation/openingHours';
import { maxBookableInstant } from '../reservation/booking-window';
import { slotPriceCents, type OffPeakHours } from '../caisse/pricing';
import {
  buildOccupancyGrid, rankGaps,
  type Gap, type GridDay, type GridResource, type OccupancyGrid,
} from './occupancyGrid';
import { insightsCached } from './insightsCache';
import { findChurn, OBSERVED_DAYS, type Churned, type Visit } from './churn';
import { monthKeys, monthLabel } from './months';
import { subscriptionKpis, type SubscriptionKpis } from '../subscription/subscriptionKpis';
import { attributedNetCents } from '../caisse/paymentAttribution';
import { PlatformBillingService } from '../platformBilling/platformBilling.service';
import { isMoney, COLLECTED_STATUSES } from '../caisse/accounting.service';
import { dueCentsFor, type PricedReservationType } from '../reservation/reservationPricing';

/**
 * Les agrégats de l'étage « Votre club » du tableau de bord.
 *
 * ⚠️ **I/O SEULEMENT** : la mesure vit dans les modules purs (`occupancyGrid`, `churn`),
 * testables sans base. Ce service charge, appelle, et rend un DTO.
 *
 * ⚠️ **La capacité ne peut pas se calculer côté client** : `frontend/lib/booking/openingHours.ts`
 * ignore le repli `openHour`/`closeHour` de `resolveWeeklyHours` et rendrait zéro minute
 * ouvrable sur toute base pas encore remplie par `backfillWeeklyHours` — c'est-à-dire la
 * production d'aujourd'hui. Même piège qu'`alertHourBounds`.
 */

/** Huit semaines : assez pour lisser les vacances d'une semaine, assez court pour rester actuel. */
export const PAST_DAYS = 56;
/** Deux semaines : au-delà, la fenêtre de réservation du club prend le relais de toute façon. */
export const FUTURE_DAYS = 14;

export interface OccupancyWindow {
  fromIso: string;
  toIso: string;
  cells: OccupancyGrid['cells'];
}

export interface OccupancyPayload {
  fromHour: number;
  toHour: number;
  timezone: string;
  past: OccupancyWindow;
  future: OccupancyWindow;
  gaps: Gap[];
}

const cents = (v: unknown) => { const n = Math.round(Number(v) * 100); return Number.isFinite(n) ? n : 0; };

/** Fenêtre des taux d'annulation et des débits d'absence. */
export const RECENT_DAYS = 90;
/** Longueur de la courbe « ont joué ». */
export const PLAYED_MONTHS = 12;

/** Longueur de la courbe de chiffre d'affaires. */
export const REVENUE_MONTHS = 12;

export interface ChurnedMember extends Churned { firstName: string; lastName: string }

export interface RevenuePayload {
  byMonth: Array<{ key: string; label: string; cents: number }>;
  /** Rendue par le SERVEUR : la tuile et la ligne de repère du graphe portent la même valeur. */
  averageCents: number;
  outstanding: { under30Cents: number; under90Cents: number; over90Cents: number; totalCents: number };
  subscriptionMonthlyCents: number;
}

export interface MembersPayload {
  young: boolean;
  churned: ChurnedMember[];
  lostCount: number;
  newThisMonth: number;
  /** Le chiffre de la FACTURATION Palova, jamais un recalcul. */
  activeMembers90d: number;
  playedByMonth: Array<{ key: string; label: string; players: number }>;
  subscriptions: SubscriptionKpis;
  cancelRate: number | null;
  noShowCount: number;
}

export class InsightsService {
  async occupancy(clubId: string, now: Date): Promise<OccupancyPayload> {
    return insightsCached(clubId, 'occupancy', () => this.computeOccupancy(clubId, now));
  }

  private async computeOccupancy(clubId: string, now: Date): Promise<OccupancyPayload> {
    const club = await prisma.club.findUniqueOrThrow({
      where: { id: clubId },
      select: {
        timezone: true, weeklyHours: true, offPeakHours: true,
        memberBookingDays: true, memberReleaseHour: true, bookingReleaseMode: true,
      },
    });
    const tz = club.timezone;

    // ⚠️ Terrains ACTIFS seulement : un court fermé pour travaux n'est pas de la capacité
    // invendue. L'y compter ferait plonger le taux au moment où le club vend le mieux le reste.
    const resources = await prisma.resource.findMany({
      where: { clubId, isActive: true },
      select: {
        id: true, weeklyHours: true, openHour: true, closeHour: true,
        price: true, offPeakPrice: true,
        clubSport: { select: { durationsMin: true } },
      },
    });

    const grilles: GridResource[] = resources.map((r) => ({
      id: r.id,
      weeklyHours: resolveWeeklyHours(
        club.weeklyHours as WeeklyHours | null,
        r.weeklyHours as WeeklyHours | null,
        r,
      ),
      priceCents: cents(r.price),
      offPeakCents: r.offPeakPrice == null ? null : cents(r.offPeakPrice),
      durationsMin: r.clubSport?.durationsMin?.length ? r.clubSport.durationsMin : [90],
    }));

    // ⚠️ `gridHourBounds` et NON `alertHourBounds` : celle-ci plafonne à 23h parce qu'un
    // créneau ne DÉMARRE pas à 24:00 — ici on dessine des plages, et la dernière heure d'un
    // club ouvert jusqu'à minuit doit apparaître.
    const bounds = gridHourBounds(grilles.map((g) => g.weeklyHours));

    const today = DateTime.fromJSDate(now, { zone: tz }).startOf('day');
    // ⚠️ Passé = J−56 → J−1 inclus : la journée EN COURS est exclue.
    const pastFrom = today.minus({ days: PAST_DAYS });
    const pastTo = today.minus({ days: 1 });
    // ⚠️ Futur plafonné par la fenêtre de réservation la plus large du club : sans ça, un club
    // à 7 jours afficherait un mur rouge sur des créneaux que personne n'a le droit de réserver.
    const limite = maxBookableInstant(
      DateTime.fromJSDate(now, { zone: tz }),
      club.memberBookingDays,
      club.bookingReleaseMode,
      club.memberReleaseHour,
    );
    const futureTo = DateTime.min(today.plus({ days: FUTURE_DAYS - 1 }), limite.startOf('day'));

    const pastDays = enumerateDays(pastFrom, pastTo);
    const futureDays = enumerateDays(today, futureTo);

    const bookings = await prisma.reservation.findMany({
      where: {
        resource: { clubId, isActive: true },
        // Une réservation ANNULÉE n'occupe rien : le créneau est revendable.
        status: { not: 'CANCELLED' },
        startTime: { lt: futureTo.plus({ days: 1 }).toJSDate() },
        endTime: { gt: pastFrom.toJSDate() },
      },
      select: { resourceId: true, startTime: true, endTime: true },
    });
    const asGrid = bookings.map((b) => ({
      resourceId: b.resourceId, startMs: b.startTime.getTime(), endMs: b.endTime.getTime(),
    }));

    const commun = {
      resources: grilles, bookings: asGrid,
      fromHour: bounds.open, toHour: bounds.close, timezone: tz,
    };
    const past = buildOccupancyGrid({ ...commun, days: pastDays });
    const future = buildOccupancyGrid({ ...commun, days: futureDays });

    // Les creux se lisent sur le PASSÉ : le futur dit ce qui reste à vendre, pas ce qui ne se
    // vend jamais.
    const gaps = rankGaps(past, {
      timezone: tz,
      offPeakHours: club.offPeakHours as OffPeakHours | null,
      resources: grilles,
      limit: 3,
    });

    return {
      fromHour: bounds.open, toHour: bounds.close, timezone: tz, gaps,
      past:   { fromIso: pastFrom.toISODate()!, toIso: pastTo.toISODate()!,  cells: past.cells },
      future: { fromIso: today.toISODate()!,    toIso: futureTo.toISODate()!, cells: future.cells },
    };
  }

  async members(clubId: string, now: Date): Promise<MembersPayload> {
    return insightsCached(clubId, 'members', () => this.computeMembers(clubId, now));
  }

  private async computeMembers(clubId: string, now: Date): Promise<MembersPayload> {
    const club = await prisma.club.findUniqueOrThrow({ where: { id: clubId }, select: { timezone: true } });
    const tz = club.timezone;
    const nowMs = now.getTime();
    const depuisObs = new Date(nowMs - OBSERVED_DAYS * 86_400_000);
    const depuisRecent = new Date(nowMs - RECENT_DAYS * 86_400_000);
    const moisCourant = DateTime.fromJSDate(now, { zone: tz }).startOf('month');
    const debutCourbe = moisCourant.minus({ months: PLAYED_MONTHS - 1 }).toJSDate();

    const [lourdes, legeres, premiere, newThisMonth, activeMembers90d, subs, cancelled, confirmed, noShowCount] =
      await Promise.all([
        // LOURDE (avec les paiements) : bornée à la fenêtre d'observation du décrochage.
        prisma.reservation.findMany({
          where: { resource: { clubId }, status: 'CONFIRMED', startTime: { gte: depuisObs, lte: now } },
          select: {
            userId: true, startTime: true,
            participants: { select: { id: true, userId: true, isOrganizer: true } },
            payments: { select: { amount: true, method: true, participantId: true, refunds: { select: { amount: true } } } },
          },
        }),
        // LÉGÈRE (sans paiement) : douze mois, juste pour « ont joué ».
        // ⚠️ Deux requêtes et non une seule sur douze mois : joindre les paiements sur un an
        // ferait des dizaines de milliers de lignes pour un chiffre qui n'en a pas besoin.
        prisma.reservation.findMany({
          where: { resource: { clubId }, status: 'CONFIRMED', startTime: { gte: debutCourbe, lte: now } },
          select: { userId: true, startTime: true, participants: { select: { userId: true } } },
        }),
        prisma.reservation.findFirst({
          where: { resource: { clubId } }, orderBy: { startTime: 'asc' }, select: { startTime: true },
        }),
        prisma.clubMembership.count({ where: { clubId, createdAt: { gte: moisCourant.toJSDate() } } }),
        // ⚠️ JAMAIS un recalcul local : la définition de « membre actif » de la facturation
        // Palova est bien plus large que « a réservé » (inscriptions tournoi / event / cours,
        // achat de carnet ou d'abonnement, réservations futures comprises). Un chiffre
        // inférieur ici ferait lire au club deux valeurs de ce qu'il paie à Palova.
        new PlatformBillingService().countActiveMembers(clubId, now),
        prisma.subscription.findMany({
          where: { clubId },
          select: { userId: true, status: true, expiresAt: true, cancelAt: true, periodPriceSnapshot: true, periodMonths: true },
        }),
        prisma.reservation.count({ where: { resource: { clubId }, status: 'CANCELLED', startTime: { gte: depuisRecent, lte: now } } }),
        prisma.reservation.count({ where: { resource: { clubId }, status: 'CONFIRMED', startTime: { gte: depuisRecent, lte: now } } }),
        prisma.payment.count({ where: { clubId, noShow: true, createdAt: { gte: depuisRecent } } }),
      ]);

    // Visites et argent attribué, joueur par joueur.
    const visits: Visit[] = [];
    const spendCentsByUser = new Map<string, number>();
    for (const r of lourdes) {
      // ⚠️ `Reservation.userId` est NULLABLE : un créneau posé au comptoir (blocage, cours
      // sans titulaire) n'appartient à personne, et ne doit compter comme la visite de
      // personne — sinon il gonfle « ont joué » et fabrique des habitués qui n'existent pas.
      const acteurs: Array<{ userId: string; participantId: string | null; isOrganizer: boolean }> =
        r.participants.length > 0
          ? r.participants.map((p) => ({ userId: p.userId, participantId: p.id, isOrganizer: p.isOrganizer }))
          : r.userId != null
            ? [{ userId: r.userId, participantId: null, isOrganizer: true }]
            : [];
      for (const a of acteurs) {
        visits.push({ userId: a.userId, startMs: r.startTime.getTime() });
        spendCentsByUser.set(
          a.userId,
          (spendCentsByUser.get(a.userId) ?? 0) + attributedNetCents(r.payments, a),
        );
      }
    }

    const churn = findChurn({
      visits, spendCentsByUser, now: nowMs,
      historyStartMs: premiere?.startTime.getTime() ?? null,
    });

    // Les noms en UNE requête, jamais une par ligne — et aucune quand personne ne décroche.
    const users = churn.churned.length > 0
      ? await prisma.user.findMany({
          where: { id: { in: churn.churned.map((c) => c.userId) } },
          select: { id: true, firstName: true, lastName: true },
        })
      : [];
    const nom = new Map(users.map((u) => [u.id, u]));

    // ⚠️ « Ont joué », et JAMAIS « membres actifs » : deux chiffres voisins portant le même
    // nom se liraient comme une erreur. Celui-ci est étroit, et assumé comme tel.
    const parMois = new Map<string, Set<string>>();
    for (const r of legeres) {
      const key = DateTime.fromJSDate(r.startTime, { zone: tz }).toFormat('yyyy-MM');
      const set = parMois.get(key) ?? new Set<string>();
      // Même règle : un créneau sans titulaire ni participant n'est la partie de personne.
      const joueurs = r.participants.length > 0
        ? r.participants.map((p) => p.userId)
        : r.userId != null ? [r.userId] : [];
      for (const id of joueurs) set.add(id);
      parMois.set(key, set);
    }
    const playedByMonth = monthKeys(now, PLAYED_MONTHS, tz).map((key) => ({
      key, label: monthLabel(key), players: parMois.get(key)?.size ?? 0,
    }));

    // ⚠️ Dénominateur nul ⇒ `null`, jamais 0 : « 0 % d'annulation » sur zéro réservation se
    // lirait comme une performance. Les PENDING sont exclues des deux côtés — une tenue de
    // place expirée n'est pas une annulation.
    const denom = cancelled + confirmed;

    return {
      young: churn.young,
      churned: churn.churned.map((c) => ({
        ...c,
        firstName: nom.get(c.userId)?.firstName ?? '',
        lastName: nom.get(c.userId)?.lastName ?? '',
      })),
      lostCount: churn.lostCount,
      newThisMonth,
      activeMembers90d,
      playedByMonth,
      subscriptions: subscriptionKpis(subs, now),
      cancelRate: denom > 0 ? Math.round((cancelled / denom) * 1000) / 1000 : null,
      noShowCount,
    };
  }

  async revenue(clubId: string, now: Date): Promise<RevenuePayload> {
    return insightsCached(clubId, 'revenue', () => this.computeRevenue(clubId, now));
  }

  private async computeRevenue(clubId: string, now: Date): Promise<RevenuePayload> {
    const club = await prisma.club.findUniqueOrThrow({
      where: { id: clubId }, select: { timezone: true, offPeakHours: true },
    });
    const tz = club.timezone;
    // ⚠️ Fenêtre CONTIGUË, initialisée à zéro : les mois sans recette se comblent, ils ne se
    // SAUTENT jamais — deux barres voisines qui seraient juin et décembre feraient lire le
    // creux de l'été comme une continuité.
    const keys = monthKeys(now, REVENUE_MONTHS, tz);
    const debut = DateTime.fromISO(`${keys[0]}-01`, { zone: tz }).startOf('month').toJSDate();

    const [payments, refunds, dues, subs] = await Promise.all([
      // ⚠️ **MÊME `where` que `AccountingService.monthlySummary`**, délibérément : les deux
      // écrans annoncent le même argent au même club, à un clic d'écart. Le filtre de statut
      // est donc `COLLECTED_STATUSES`, importé et jamais recopié.
      // ⚠️ Un paiement REFUNDÉ en fait partie : son montant a bien été encaissé, c'est la
      // ligne `Refund` qui le retire. L'exclure le retrancherait deux fois.
      prisma.payment.findMany({
        where: { clubId, createdAt: { gte: debut }, status: { in: [...COLLECTED_STATUSES] } },
        select: { amount: true, method: true, createdAt: true },
      }),
      prisma.refund.findMany({
        where: { clubId, createdAt: { gte: debut } },
        select: { amount: true, method: true, createdAt: true },
      }),
      // L'ardoise est bornée à la même fenêtre de douze mois que la courbe : « plus de
      // 90 jours » veut donc dire « entre trois mois et un an ». Un club ne court pas après
      // plus vieux, et la requête reste bornée.
      prisma.reservation.findMany({
        where: { resource: { clubId }, status: { not: 'CANCELLED' }, startTime: { gte: debut, lte: now } },
        select: {
          totalPrice: true, priceSet: true, type: true, startTime: true, endTime: true,
          resource: { select: { price: true, offPeakPrice: true } },
          payments: { select: { amount: true, refundedAmount: true } },
        },
      }),
      prisma.subscription.findMany({
        where: { clubId },
        select: { userId: true, status: true, expiresAt: true, cancelAt: true, periodPriceSnapshot: true, periodMonths: true },
      }),
    ]);

    const moisDe = (d: Date) => DateTime.fromJSDate(d, { zone: tz }).toFormat('yyyy-MM');
    const parMois = new Map<string, number>(keys.map((k) => [k, 0]));
    // ⚠️ `isMoney` est le SEUL juge de « c'est de l'argent qui rentre » : SUBSCRIPTION,
    // MEMBER, PACK_CREDIT et WALLET sont des consommations de prépayé — l'euro est entré à la
    // vente. Les compter doublerait le chiffre d'affaires.
    for (const p of payments) {
      if (!isMoney(p.method)) continue;
      const k = moisDe(p.createdAt);
      if (parMois.has(k)) parMois.set(k, parMois.get(k)! + cents(p.amount));
    }
    for (const r of refunds) {
      if (!isMoney(r.method)) continue;
      const k = moisDe(r.createdAt);
      if (parMois.has(k)) parMois.set(k, parMois.get(k)! - cents(r.amount));
    }
    const byMonth = keys.map((key) => ({ key, label: monthLabel(key), cents: parMois.get(key) ?? 0 }));
    const total = byMonth.reduce((s, m) => s + m.cents, 0);

    // L'ardoise, par âge de la réservation.
    // ⚠️ Le dû passe par `dueCentsFor` (module pur, jumelé au `dueCents` du frontend), jamais
    // par un calcul de prix maison : `priceSet` y est le seul juge du repli tarif, sans quoi
    // un créneau OFFERT se refacturerait tout seul à la lecture.
    // ⚠️ Le net se lit sur `payment.refundedAmount`, comme `listClubReservations` et la Caisse :
    // c'est à ELLES que le club comparera ce chiffre.
    let under30 = 0, under90 = 0, over90 = 0;
    for (const r of dues) {
      const du = dueCentsFor({
        priceSet: r.priceSet === true,
        totalPriceCents: cents(r.totalPrice),
        type: r.type as PricedReservationType,
        tariffCents: r.resource
          ? slotPriceCents(
              club.offPeakHours as OffPeakHours | null, r.startTime, r.endTime, tz,
              cents(r.resource.price),
              r.resource.offPeakPrice != null ? cents(r.resource.offPeakPrice) : null,
            )
          : 0,
      });
      const paye = r.payments.reduce((s, p) => s + cents(p.amount) - cents(p.refundedAmount), 0);
      const reste = Math.max(0, du - paye);
      if (reste <= 0) continue;
      const ageJours = (now.getTime() - r.startTime.getTime()) / 86_400_000;
      if (ageJours < 30) under30 += reste;
      else if (ageJours < 90) under90 += reste;
      else over90 += reste;
    }

    return {
      byMonth,
      averageCents: byMonth.length > 0 ? Math.round(total / byMonth.length) : 0,
      outstanding: {
        under30Cents: under30, under90Cents: under90, over90Cents: over90,
        totalCents: under30 + under90 + over90,
      },
      subscriptionMonthlyCents: subscriptionKpis(subs, now).monthlyRevenueCents,
    };
  }
}

/** Les journées de [from, to] inclus, avec leur jour de semaine Luxon. */
function enumerateDays(from: DateTime, to: DateTime): GridDay[] {
  const out: GridDay[] = [];
  for (let d = from; d <= to; d = d.plus({ days: 1 })) {
    const iso = d.toISODate();
    if (iso) out.push({ isoDate: iso, weekday: d.weekday });
  }
  return out;
}
