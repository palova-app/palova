// ReservationService, maillon « listings » (découpage du 2026-10-13). Les méthodes sont recopiées
// telles quelles depuis l'ancien `reservation.service.ts` ; la classe publique reste
// `ReservationService`, qui hérite de toute la chaîne. Une méthode nouvelle va dans le maillon
// de son sujet (un maillon ne peut appeler que lui-même et ceux qui le précèdent).
import { Prisma } from '@prisma/client';
import { DateTime } from 'luxon';
import { prisma } from '../../db/prisma';
import { slotPriceCents, classifySlot, OffPeakHours } from '../caisse/pricing';
import { PackageService } from '../caisse/package.service';
import { SubscriptionService } from '../subscription/subscription.service';
import { capacityFor, capacityOf } from '../../utils/courtType';
import { sportHasTeams } from '../rating/level';
import { effectiveTeams } from '../match/matchTeams';
import { coveringWhere } from '../subscription/subscriptionPeriod';
import { subscriptionCapReached, coverageWaived } from '../subscription/subscriptionCoverage';
import { serializableTx } from '../../db/serializable';
import { WeeklyHours, resolveWeeklyHours, dayHours } from './openingHours';
import { shareDivisor } from '../match/matchShares';
import { noShowChargeable } from './noShow';
import { AGENDA_WINDOW_DAYS, soldWholeOf } from './reservationShared';
import { ReservationSeries } from './series';
import { accessControl } from '../access/accessControl.service';

export class ReservationListings extends ReservationSeries {
  /**
   * Agenda d'un joueur (« Mon agenda ») : les réservations dont il est TITULAIRE **et** celles
   * où il n'est que joueur — partie ouverte rejointe, ou invitation sur la résa privée d'un ami.
   * Rejoindre une partie ne crée qu'un `ReservationParticipant` : sans la branche `participants`,
   * ces créneaux n'apparaissaient dans aucun agenda.
   *
   * `viewerIsOrganizer` (= titulaire, `Reservation.userId`) est le discriminant qui gouverne les
   * actions côté client — c'est le prédicat exact des gardes `UNAUTHORIZED` de ce service, à ne
   * pas confondre avec `ReservationParticipant.isOrganizer`, qui est un autre flag.
   *
   * La fenêtre `startTime` est posée **hors du `OR`** pour que les deux branches restent indexées
   * (`@@index([userId, startTime])` et `ReservationParticipant @@index([userId])`).
   */
  async listUserReservations(userId: string) {
    const from = new Date(Date.now() - AGENDA_WINDOW_DAYS * 86_400_000);
    const rows = await prisma.reservation.findMany({
      // `some` compile en EXISTS : être à la fois titulaire ET participant ne duplique pas la ligne.
      where: { startTime: { gte: from }, OR: [{ userId }, { participants: { some: { userId } } }] },
      orderBy: { startTime: 'desc' },
      take: 500,
      include: {
        resource: {
          select: {
            id: true, name: true, attributes: true,
            clubSport: { select: { sport: { select: { key: true, soldWhole: true, name: true } } } },
            club: { select: { name: true, slug: true, timezone: true, accentColor: true, playerChangeCutoffHours: true, cancellationCutoffHours: true, refundOnCancelWithinCutoff: true } },
          },
        },
        participants: {
          orderBy: { joinedAt: 'asc' },
          select: { id: true, userId: true, isOrganizer: true, share: true, team: true, slot: true, user: { select: { firstName: true, lastName: true, avatarUrl: true, pseudo: true, playingSide: true } } },
        },
      },
    });

    // Collecte les paires (participant, sport du terrain) pour un seul appel multi-sport.
    const pairs = rows.flatMap((r) => r.participants.map((p) => ({ userId: p.userId, sportKey: r.resource.clubSport.sport.key })));
    const levels = await this.ratingService.getLevelsBySport(pairs);

    const access = await accessControl.viewsFor(rows.map((r) => r.id), userId);

    return rows.map((row) => {
      const { participants, resource } = row;
      const { attributes, clubSport, ...resourcePublic } = resource;
      const sportKey = clubSport.sport.key;
      const capacity = capacityOf(sportKey, attributes, row.playFormat);
      // Même prédicat que `mapOwnPlayers` ci-dessus — deux dérivations jumelles, une seule règle.
      const teamed = sportHasTeams(sportKey)
        ? effectiveTeams(participants, capacity)
        : participants.map((p) => ({ ...p, team: null as 1 | 2 | null, slot: null as number | null }));
      const mine = participants.find((p) => p.userId === userId);
      // Projection explicite : un spread `...rest` enverrait notes/seriesId/cgvAcceptedAt/userId
      // à des joueurs qui ne sont pas titulaires de la réservation.
      return {
        id: row.id,
        startTime: row.startTime,
        endTime: row.endTime,
        status: row.status,
        totalPrice: row.totalPrice,
        visibility: row.visibility,
        competitive: row.competitive,
        playFormat: row.playFormat ?? null,
        targetLevelMin: row.targetLevelMin,
        targetLevelMax: row.targetLevelMax,
        gender: row.matchGender ?? null,
        viewerIsOrganizer: row.userId === userId,
        myShare: mine?.share != null ? Number(mine.share) : null,
        access: access[row.id] ?? null,
        resource: { ...resourcePublic, sport: { key: clubSport.sport.key, name: clubSport.sport.name } },
        capacity,
        participants: teamed.map((p) => ({
          id: p.id, userId: p.userId, isOrganizer: p.isOrganizer,
          firstName: p.user.firstName, lastName: p.user.lastName, pseudo: p.user.pseudo, avatarUrl: p.user.avatarUrl,
          level: levels[`${p.userId}:${sportKey}`] ?? null,
          team: p.team,
          slot: p.slot,
          playingSide: p.user.playingSide ?? null,
        })),
      };
    });
  }

  /**
   * Balayage automatique (Caisse/Planning) : couvre par abonnement toute place non réglée
   * (titulaire ou participant) d'une réservation COURT confirmée du jour, quand le joueur a un
   * abonnement actif qui couvre le créneau (sport + heures pleines/creuses, plafond jour/semaine).
   * Un vrai paiement `SUBSCRIPTION` est créé — même mécanisme que la réservation en ligne
   * (`confirmReservation`), mais appliqué joueur par joueur plutôt qu'au seul organisateur.
   * Best-effort par place : la vérification du reste dû est refaite dans la transaction pour
   * rester safe si un encaissement manuel arrive entre le balayage et l'écriture.
   */
  async autoApplySubscriptionCoverage(clubId: string, date?: string): Promise<{ applied: number }> {
    const where: Prisma.ReservationWhereInput = { resource: { clubId }, type: 'COURT', status: 'CONFIRMED' };
    if (date) {
      where.startTime = { lt: new Date(`${date}T23:59:59.999Z`) };
      where.endTime   = { gt: new Date(`${date}T00:00:00.000Z`) };
    }

    const reservations = await prisma.reservation.findMany({
      where,
      select: {
        id: true, userId: true, totalPrice: true, startTime: true, endTime: true, playFormat: true,
        resource: {
          select: {
            price: true, offPeakPrice: true,
            attributes: true, // format → capacité pour la part d'abonnement
            clubSport: { select: { sport: { select: { key: true, soldWhole: true } } } },
            club: { select: { offPeakHours: true, timezone: true } },
          },
        },
        participants: { select: { id: true, userId: true, share: true } },
        payments: { select: { amount: true, refundedAmount: true, participantId: true, method: true } },
      },
    });
    if (reservations.length === 0) return { applied: 0 };

    const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
    const refundableCents = (p: { amount: unknown; refundedAmount: unknown }) =>
      Math.round(num(p.amount) * 100) - Math.round(num(p.refundedAmount) * 100);

    interface Slot {
      reservationId: string; participantId: string | null; userId: string;
      /** reste dû de la place au moment du scan (assiette de la décision de couverture) */
      dueCents: number;
      /** dû TOTAL de la place (share du participant, ou dû de la résa pour le titulaire) */
      fullDueCents: number;
      /** dû TOTAL de la réservation — plafond global re-vérifié en transaction : la somme des
       *  paiements (anonymes au comptoir compris) ne doit JAMAIS dépasser le dû de la résa. */
      reservationDueCents: number;
      /** une PART nominale = prix ÷ capacité du terrain : un abonnement (avantage personnel)
       *  ne couvre jamais plus d'une part, même pour une résa jouée en solo. */
      nominalShareCents: number;
      /** part déjà couverte par un abonnement sur cette place (paiement au booking ou balayage
       *  précédent) → on ne complète jamais au-delà d'UNE part. */
      subOnPlaceCents: number;
      /** déjà payé sur la place TOUS MOYENS confondus (CB en ligne, espèces, abo…) : une part
       *  déjà réglée ne reçoit JAMAIS de complément d'abonnement — sinon l'abonnement financerait
       *  invisiblement la place d'un autre joueur (place « réglée » sans paiement propre). */
      paidOnPlaceCents: number;
      sportKey: string; isOffPeak: boolean; startTime: Date; tz: string;
    }
    const slots: Slot[] = [];
    const subCents = (p: { amount: unknown; refundedAmount: unknown; method?: unknown }) =>
      p.method === 'SUBSCRIPTION' ? refundableCents(p) : 0;

    for (const r of reservations) {
      const sportKey = r.resource.clubSport?.sport?.key ?? '';
      const off = r.resource.club.offPeakHours as OffPeakHours | null;
      const tz = r.resource.club.timezone;
      const isOffPeak = classifySlot(off, r.startTime, r.endTime, tz) === 'OFF_PEAK';

      let reservationDueCents = Math.round(num(r.totalPrice) * 100);
      if (reservationDueCents <= 0) {
        reservationDueCents = slotPriceCents(
          off, r.startTime, r.endTime, tz,
          Math.round(num(r.resource.price) * 100),
          r.resource.offPeakPrice != null ? Math.round(num(r.resource.offPeakPrice) * 100) : null,
        );
      }
      if (reservationDueCents <= 0) continue;
      // Résa déjà soldée au niveau GLOBAL (paiements anonymes au comptoir compris) → rien à
      // couvrir, même si la place nommée du joueur n'a aucun paiement qui lui est lié.
      const totalPaidCents = r.payments.reduce((s, p) => s + refundableCents(p), 0);
      if (reservationDueCents - totalPaidCents <= 0) continue;

      const format = (r.resource.attributes as { format?: string } | null)?.format;
      const nominalShareCents = Math.round(reservationDueCents / shareDivisor(soldWholeOf(r.resource), capacityFor(sportKey, format, r.playFormat)));

      if (r.participants.length === 0) {
        if (!r.userId) continue;
        const ownPays = r.payments.filter((p) => !p.participantId);
        // ⚠️ Le club a retiré la couverture ICI : on ne la repose pas. Sans ça, « annuler »
        // au comptoir était défait par ce balayage dans la seconde qui suit.
        if (coverageWaived(ownPays)) continue;
        const paidCents = ownPays.reduce((s, p) => s + refundableCents(p), 0);
        const remaining = reservationDueCents - paidCents;
        if (remaining <= 0) continue;
        const subOnPlaceCents = r.payments.filter((p) => !p.participantId).reduce((s, p) => s + subCents(p), 0);
        slots.push({ reservationId: r.id, participantId: null, userId: r.userId, dueCents: remaining, fullDueCents: reservationDueCents, reservationDueCents, nominalShareCents, subOnPlaceCents, paidOnPlaceCents: paidCents, sportKey, isOffPeak, startTime: r.startTime, tz });
      } else {
        for (const p of r.participants) {
          const fullDueCents = Math.round(num(p.share) * 100);
          if (fullDueCents <= 0) continue;
          const ownPays = r.payments.filter((pay) => pay.participantId === p.id);
          // ⚠️ Même garde que ci-dessus : la couverture retirée à la main ne revient pas seule.
          if (coverageWaived(ownPays)) continue;
          const paidCents = ownPays.reduce((s, pay) => s + refundableCents(pay), 0);
          const remaining = fullDueCents - paidCents;
          if (remaining <= 0) continue;
          const subOnPlaceCents = ownPays.reduce((s, pay) => s + subCents(pay), 0);
          slots.push({ reservationId: r.id, participantId: p.id, userId: p.userId, dueCents: remaining, fullDueCents, reservationDueCents, nominalShareCents, subOnPlaceCents, paidOnPlaceCents: paidCents, sportKey, isOffPeak, startTime: r.startTime, tz });
        }
      }
    }
    if (slots.length === 0) return { applied: 0 };

    const userIds = [...new Set(slots.map((s) => s.userId))];
    const subs = await prisma.subscription.findMany({
      where: { clubId, userId: { in: userIds }, ...coveringWhere(new Date()) },
    });
    const subsByUser = new Map<string, typeof subs>();
    for (const sub of subs) {
      const list = subsByUser.get(sub.userId) ?? [];
      list.push(sub);
      subsByUser.set(sub.userId, list);
    }

    let applied = 0;
    for (const slot of slots) {
      let covering: typeof subs[number] | null = null;
      let coverCents = 0;
      for (const sub of subsByUser.get(slot.userId) ?? []) {
        // Assiette = UNE part nominale (prix ÷ capacité), jamais la part réelle inflée d'une
        // résa jouée en solo. Deux bornes : ce que l'abonnement peut couvrir moins ce qu'un
        // abonnement a déjà posé sur la place (un DISCOUNT ne s'applique qu'une fois), ET le
        // reste dû de la part TOUS MOYENS confondus (une part déjà réglée en CB/espèces ne
        // reçoit aucun complément — l'abonnement ne finance jamais la place d'un autre joueur).
        // Le complément ne dépasse pas non plus le reste dû réel de la place.
        const decision = SubscriptionService.coverageFor(
          { sportKeys: sub.sportKeys, offPeakOnly: sub.offPeakOnly, benefit: sub.benefit, discountPercent: sub.discountPercent },
          { sportKey: slot.sportKey, isOffPeak: slot.isOffPeak, dueCents: slot.nominalShareCents },
        );
        const nominalRemaining = Math.max(0, slot.nominalShareCents - slot.paidOnPlaceCents);
        const allowed = Math.min(Math.max(0, decision.coverCents - slot.subOnPlaceCents), nominalRemaining);
        const toCover = Math.min(allowed, slot.dueCents);
        if (decision.covered && toCover > 0) { covering = sub; coverCents = toCover; break; }
      }
      if (!covering) continue;

      // Même comptage de plafond que les deux autres chemins de couverture — cf.
      // `subscriptionCoverage.ts`, point de passage unique.
      if (await subscriptionCapReached(prisma, covering, {
        startTime: slot.startTime, timezone: slot.tz, reservationId: slot.reservationId,
      })) continue;

      const sub = covering;
      try {
        const didApply = await serializableTx(async (tx) => {
          // Reste dû GLOBAL de la résa (tous paiements, anonymes compris) : plafond absolu —
          // on n'encaisse jamais au-delà du dû de la réservation, même quand la place du
          // joueur n'a aucun paiement qui lui est lié.
          const resWhere = { reservationId: slot.reservationId };
          const [paidAllAgg, refundAllAgg] = await Promise.all([
            tx.payment.aggregate({ _sum: { amount: true }, where: resWhere }),
            tx.refund.aggregate({ _sum: { amount: true }, where: { payment: resWhere } }),
          ]);
          const paidAllCents = Math.round(num(paidAllAgg._sum.amount) * 100) - Math.round(num(refundAllAgg._sum.amount) * 100);
          let remaining = slot.reservationDueCents - paidAllCents;
          // Place nommée : borné aussi au reste dû de la place elle-même (recalculé à neuf —
          // dû total de la place moins ses paiements, pas de double soustraction du scan),
          // ET au reste de sa part NOMINALE tous moyens confondus (course : un encaissement
          // de la part arrivé entre le scan et l'écriture annule le complément).
          if (slot.participantId) {
            const pWhere = { participantId: slot.participantId };
            const [paidAgg, refundAgg] = await Promise.all([
              tx.payment.aggregate({ _sum: { amount: true }, where: pWhere }),
              tx.refund.aggregate({ _sum: { amount: true }, where: { payment: pWhere } }),
            ]);
            const paidCents = Math.round(num(paidAgg._sum.amount) * 100) - Math.round(num(refundAgg._sum.amount) * 100);
            remaining = Math.min(remaining, slot.fullDueCents - paidCents, Math.max(0, slot.nominalShareCents - paidCents));
          } else {
            // Titulaire : sa part nominale est couverte en premier par les paiements anonymes
            // (attribution haut-en-bas, miroir de slotStatuses côté caisse).
            remaining = Math.min(remaining, Math.max(0, slot.nominalShareCents - paidAllCents));
          }
          const amountCents = Math.min(coverCents, remaining);
          if (amountCents <= 0) return false;
          const receiptNo = await PackageService.nextReceiptNo(tx, clubId);
          await tx.payment.create({
            data: {
              reservationId: slot.reservationId, participantId: slot.participantId, clubId,
              amount: new Prisma.Decimal(amountCents / 100), method: 'SUBSCRIPTION', sourceSubscriptionId: sub.id,
              receiptNo,
            },
          });
          return true;
        });
        // Incrément HORS transaction : le retry peut ré-exécuter le callback, mais `applied`
        // ne doit compter que le travail réellement commité.
        if (didApply) applied += 1;
      } catch { /* une place en échec ne doit pas bloquer les autres ; retentée au prochain chargement */ }
    }
    return { applied };
  }

  /** Planning club : toutes les réservations d'un club, filtrables. */
  async listClubReservations(params: {
    clubId: string;
    date?: string;
    resourceId?: string;
    status?: 'PENDING' | 'CONFIRMED' | 'CANCELLED';
  }) {
    // Le club est lu AVANT le `where` : la journée se borne à SON fuseau (cf. plus bas).
    const club = await prisma.club.findUniqueOrThrow({
      where: { id: params.clubId },
      // `cancellationCutoffHours` : sert à `noShowChargeable` (une annulation en deçà de la
      // limite vient forcément du joueur, dans son bon droit — jamais facturable).
      select: { timezone: true, offPeakHours: true, weeklyHours: true, cancellationCutoffHours: true },
    });

    const where: Prisma.ReservationWhereInput = {
      resource: { clubId: params.clubId },
    };
    if (params.resourceId) where.resourceId = params.resourceId;
    if (params.status)     where.status = params.status;

    // ⚠️ Journée bornée au fuseau DU CLUB, jamais en UTC : à Paris l'été, une journée UTC
    // perd les réservations de 22h à minuit et hérite de celles de la veille.
    // ⚠️ `plus({ days: 1 })`, jamais `plus({ hours: 24 })` — un jour de changement d'heure
    // ne fait pas 24 heures (même règle que `dayBounds`, services/reservation/openingHours.ts).
    let dayStartLocal: DateTime | null = null;
    if (params.date) {
      dayStartLocal = DateTime.fromISO(params.date, { zone: club.timezone }).startOf('day');
      if (!dayStartLocal.isValid) throw new Error('INVALID_DATE');
      where.startTime = { lt: dayStartLocal.plus({ days: 1 }).toJSDate() };
      where.endTime   = { gt: dayStartLocal.toJSDate() };
    }

    const reservations = await prisma.reservation.findMany({
      where,
      orderBy: { startTime: 'asc' },
      include: {
        resource: { select: { id: true, name: true, price: true, offPeakPrice: true } },
        user:     { select: { id: true, firstName: true, lastName: true, email: true } },
        payments: {
          select: { id: true, amount: true, refundedAmount: true, method: true, payerName: true, note: true, createdAt: true, participantId: true, receiptNo: true },
          orderBy: { createdAt: 'asc' },
        },
        participants: {
          orderBy: { joinedAt: 'asc' },
          select: { id: true, userId: true, share: true, isOrganizer: true, user: { select: { firstName: true, lastName: true } } },
        },
        lesson: { select: { id: true, capacity: true, lessonKind: true, coach: { select: { name: true, photoUrl: true } } } },
      },
    });

    // Empreintes Stripe : quels organisateurs ont une carte enregistrée ?
    const organizerUserIds = reservations
      .flatMap((r) => (r.participants ?? []).filter((p) => p.isOrganizer).map((p) => p.userId))
      .filter((id): id is string => id != null);

    const withFingerprint = organizerUserIds.length > 0
      ? await prisma.clubStripeCustomer.findMany({
          where: {
            clubId: params.clubId,
            userId: { in: organizerUserIds },
            defaultPaymentMethodId: { not: null },
          },
          select: { userId: true },
        })
      : [];

    const fingerprintSet = new Set(withFingerprint.map((f) => f.userId));
    const now = new Date();

    // Récidive : combien de débits d'absence ce joueur a DÉJÀ eus dans ce club, toutes
    // réservations confondues.
    // ⚠️ La modale de débit l'annonçait déjà (« déjà facturé 1 fois »), mais SEULEMENT une fois
    // le geste engagé — et comme le décompte est club-wide, le débit précédent porte sur une
    // AUTRE réservation : il n'apparaît nulle part dans celle qu'on regarde. Le club décidait
    // donc de débiter une carte sans savoir qu'il l'avait déjà fait.
    // ⚠️ Restreint aux organisateurs des résas RÉELLEMENT facturables : sur une journée
    // ordinaire, la requête ne part pas du tout.
    const recidivistIds = reservations
      .filter((r) => noShowChargeable(r, club.cancellationCutoffHours, now))
      .map((r) => (r.participants ?? []).find((p) => p.isOrganizer)?.userId)
      .filter((id): id is string => id != null && fingerprintSet.has(id));

    const pastNoShows = recidivistIds.length > 0
      ? await prisma.payment.findMany({
          where: { clubId: params.clubId, noShow: true, participant: { userId: { in: recidivistIds } } },
          select: { participant: { select: { userId: true } } },
        })
      : [];
    const noShowCountByUser = new Map<string, number>();
    for (const p of pastNoShows) {
      const uid = p.participant?.userId;
      if (uid) noShowCountByUser.set(uid, (noShowCountByUser.get(uid) ?? 0) + 1);
    }

    // Dû par résa = prix, sinon prix du créneau au tarif du terrain (COURT), sinon 0 —
    // exposé en `dueAmount` (cf. mapReservation) : le frontend ne recalcule plus.
    let totalC = 0, paidC = 0, outstandingC = 0, soldMinutes = 0;
    const withPaid = reservations.map((r) => {
      const enriched = this.mapReservation(r, club);
      const organizerUserId = (r.participants ?? []).find((p) => p.isOrganizer)?.userId ?? null;
      const hasCardFingerprint = organizerUserId != null && fingerprintSet.has(organizerUserId);
      (enriched as any).hasCardFingerprint = hasCardFingerprint;
      // ⚠️ Le client ne redéduit JAMAIS « facturable » d'un statut ou d'une date : la règle vit
      // dans `noShowChargeable`, avec la garde de la route. Un miroir client dériverait, et
      // c'est une CARTE BANCAIRE qui est au bout.
      (enriched as any).canChargeNoShow = hasCardFingerprint
        && noShowChargeable(r, club.cancellationCutoffHours, now);
      // Compté pour les seules résas facturables (cf. `recidivistIds`) : ailleurs, 0.
      (enriched as any).organizerNoShowCount = organizerUserId != null
        ? noShowCountByUser.get(organizerUserId) ?? 0
        : 0;
      if (r.status !== 'CANCELLED') {
        const dueC = Math.round(Number(enriched.dueAmount) * 100);
        const pC   = Math.round(Number(enriched.paidAmount) * 100);
        totalC += dueC;
        paidC  += pC;
        outstandingC += Math.max(0, dueC - pC); // clamp PAR résa : une surpayée ne masque pas le dû d'une autre
        const startMs = r.startTime ? new Date(r.startTime).getTime() : NaN;
        const endMs   = r.endTime   ? new Date(r.endTime).getTime()   : NaN;
        if (Number.isFinite(startMs) && Number.isFinite(endMs)) {
          soldMinutes += Math.max(0, Math.round((endMs - startMs) / 60000));
        }
      }
      return enriched;
    });

    // Capacité vendable du jour = minutes ouvrables cumulées des terrains ACTIFS.
    //
    // ⚠️ Le calcul vit ICI, pas côté client : le miroir `frontend/lib/booking/openingHours.ts` ne
    // connaît ni les horaires d'un terrain détaché ni le repli sur openHour/closeHour de
    // `resolveWeeklyHours`. Refait là-bas, il rendrait 0 minute ouvrable sur toute base
    // migrée mais pas encore remplie par `backfillWeeklyHours` — la production d'aujourd'hui.
    //
    // ⚠️ Terrains ACTIFS seulement : un court fermé pour travaux n'est pas de la capacité
    // invendue. L'y compter ferait plonger le taux au moment où le club vend le mieux le reste.
    let capacityMinutes = 0;
    if (dayStartLocal) {
      const resources = await prisma.resource.findMany({
        where: {
          clubId: params.clubId,
          isActive: true,
          // Un planning filtré sur un terrain doit rapporter la capacité de CE terrain.
          ...(params.resourceId ? { id: params.resourceId } : {}),
        },
        select: { weeklyHours: true, openHour: true, closeHour: true },
      });
      const weekday = dayStartLocal.weekday; // 1 = lundi … 7 = dimanche (convention Luxon)
      for (const r of resources) {
        const weekly = resolveWeeklyHours(
          club.weeklyHours as WeeklyHours | null,
          r.weeklyHours as WeeklyHours | null,
          r,
        );
        const hours = dayHours(weekly, weekday);
        if (hours) capacityMinutes += hours.closeMin - hours.openMin;
      }
    }

    const euros = (c: number) => (c / 100).toFixed(2);
    return {
      reservations: withPaid,
      summary: {
        total:       euros(totalC),
        paid:        euros(paidC),
        paidTotal:   euros(paidC), // compat ascendante
        outstanding: euros(outstandingC),
        // Bruts : le client fait la division et décide de ne rien afficher si la capacité est nulle.
        capacityMinutes,
        soldMinutes,
      },
    };
  }
}
