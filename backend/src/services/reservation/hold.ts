// ReservationService, maillon « hold » (découpage du 2026-10-13). Les méthodes sont recopiées
// telles quelles depuis l'ancien `reservation.service.ts` ; la classe publique reste
// `ReservationService`, qui hérite de toute la chaîne. Une méthode nouvelle va dans le maillon
// de son sujet (un maillon ne peut appeler que lui-même et ceux qui le précèdent).
import { Prisma } from '@prisma/client';
import { prepareWaitlistHold, confirmWaitlistHold } from '../waitlist/waitlistAccess';
import { DateTime } from 'luxon';
import { accessControl } from '../access/accessControl.service';
import { prisma } from '../../db/prisma';
import { stripe } from '../../db/stripe';
import { slotPriceCents, classifySlot, effectiveSlotPriceCents, OffPeakHours } from '../caisse/pricing';
import { loadActivePromotions } from '../caisse/promotion.service';
import { PackageService } from '../caisse/package.service';
import { SubscriptionService } from '../subscription/subscription.service';
import { playerCount, capacityFor, capacityOf, defaultPlayFormat, assertPlayFormat } from '../../utils/courtType';
import { notifyMatchPartnersInvited, notifyReservationConfirmed, notifyOpenMatchProposed } from '../../email/notifications';
import { HOLD_TTL_SECONDS } from './holdWindow';
import { assertRateLimit } from '../infra/rateLimit';
import { sportHasLevels, sportHasOpenMatches } from '../rating/level';
import { assertRosterGender, type OpenMatchGenderValue } from '../match/matchTeams';
import { isCovering } from '../subscription/subscriptionPeriod';
import { subscriptionCapReached } from '../subscription/subscriptionCoverage';
import { serializableTx } from '../../db/serializable';
import { slotGridError, effectiveDurations, effectiveSlotStep } from './slotGrid';
import { acquireHoldLock, releaseHoldLock } from './holdLock';
import { WeeklyHours, resolveWeeklyHours } from './openingHours';
import { shareDivisor } from '../match/matchShares';
import { clubAmountOfIntent, feeOfIntent } from '../caisse/platformFee';
import { HoldSlotParams, HOLD_EXPIRY_MS, HOLD_RATE_LIMIT_MAX, HOLD_RATE_LIMIT_WINDOW_SEC, PAST_SLOT_GRACE_MS, soldWholeOf, shareRuleOf } from './reservationShared';
import { ReservationCancel } from './cancel';

export class ReservationHold extends ReservationCancel {
  async holdSlot({ resourceId, userId, startTime, endTime, partnerUserIds, visibility, targetLevelMin, targetLevelMax, waitlist }: HoldSlotParams) {
    await assertRateLimit('reservation:hold', userId, HOLD_RATE_LIMIT_MAX, HOLD_RATE_LIMIT_WINDOW_SEC);

    // ⚠️ Le verrou couvre l'INTERVALLE : depuis que le pas de grille peut être plus court que
    // la durée, 9h00-10h30 et 9h30-11h00 se chevauchent sans partager d'heure de début.
    const acquired = await acquireHoldLock(resourceId, startTime, endTime, userId, HOLD_TTL_SECONDS);
    if (!acquired) throw new Error('SLOT_ALREADY_HELD');

    try {
      const resource = await prisma.resource.findUniqueOrThrow({
        where: { id: resourceId },
        select: {
          price: true,
          offPeakPrice: true,
          clubId: true,
          attributes: true,
          isActive: true,
          // openHour/closeHour : repli seulement, quand rien n'est réglé (resolveWeeklyHours).
          weeklyHours: true, openHour: true, closeHour: true,
          // Pas de la grille : la MÊME résolution qu'en lecture (effectiveSlotStep), sans
          // quoi holdSlot refuserait un créneau que la grille vient d'afficher.
          slotStepMin: true,
          // `key` : le placement par côté de jeu déclaré ne vaut qu'en padel (spec 2026-08-15).
          clubSport: { select: { slotStepMin: true, durationsMin: true, sport: { select: { key: true, soldWhole: true, defaultDurationsMin: true } } } },
          club: { select: { status: true, timezone: true, offPeakHours: true, weeklyHours: true, publicBookingDays: true, memberBookingDays: true, bookingQuotas: true, bookingReleaseMode: true, publicReleaseHour: true, memberReleaseHour: true } },
        },
      });

      // La grille publique ne montre que les terrains actifs d'un club actif
      // (availability.service.ts) ; holdSlot, lui, ne regardait ni l'un ni l'autre. Même
      // code d'erreur dans les deux cas : ne pas révéler l'état d'un club depuis ici.
      if (!resource.isActive || resource.club.status !== 'ACTIVE') {
        throw new Error('RESOURCE_NOT_FOUND');
      }

      // Le créneau demandé doit être une case de la grille AFFICHÉE : durée proposée par le
      // club pour ce sport, alignée depuis l'ouverture, dans les heures du terrain. Sans ce
      // contrôle, (startTime, endTime) était pris tel quel dans le body — d'où la journée
      // entière au prix d'un créneau, et le verrou fantôme d'une durée nulle.
      const gridError = slotGridError({
        startTime, endTime,
        weeklyHours: resolveWeeklyHours(
          resource.club.weeklyHours as WeeklyHours | null,
          resource.weeklyHours as WeeklyHours | null,
          resource,
        ),
        timezone: resource.club.timezone,
        allowedDurationsMin: effectiveDurations(
          resource.clubSport.durationsMin,
          resource.clubSport.sport.defaultDurationsMin,
        ),
        slotStepMin: effectiveSlotStep(
          resource.slotStepMin,
          resource.clubSport.slotStepMin,
          (endTime.getTime() - startTime.getTime()) / 60_000,
        ),
      });
      if (gridError) throw new Error(gridError);

      // Réserver dans le passé échappait aussi au quota (qui ne compte que le futur) et
      // permettait de fabriquer un match déjà « joué ». Le client rend d'ailleurs déjà les
      // créneaux passés non réservables. Tolérance courte : à la bascule d'un créneau, une
      // requête légitime partie à 8h59m59s peut arriver après 9h.
      // Horloge Luxon (et non `Date.now()`) : c'est celle de `maxBookableInstant` juste en
      // dessous, donc une seule horloge gouverne toute la fenêtre de réservation.
      if (startTime.getTime() < DateTime.now().toMillis() - PAST_SLOT_GRACE_MS) {
        throw new Error('RESERVATION_IN_PAST');
      }

      const { isSubscriber } = await this.assertMembershipAndWindow(resource, userId, startTime);
      await this.assertQuota(resource.club, resource.clubId, userId, isSubscriber, startTime, endTime);

      const holdExpiryCutoff = new Date(Date.now() - HOLD_EXPIRY_MS);

      const conflicts = await prisma.reservation.count({
        where: {
          resourceId,
          OR: [
            { status: 'CONFIRMED' },
            { status: 'PENDING', createdAt: { gt: holdExpiryCutoff } },
          ],
          startTime: { lt: endTime },
          endTime: { gt: startTime },
        },
      });

      if (conflicts > 0) {
        await releaseHoldLock(resourceId, startTime, endTime);
        throw new Error('SLOT_NOT_AVAILABLE');
      }

      // Partenaires (membres du club) : validés avant création, dans le try → lock relâché si erreur.
      const format = (resource.attributes as { format?: string } | null)?.format;
      // Simple ou double : la tenue de place pose le DÉFAUT du sport ; la confirmation
      // (`applyHoldSetup`) fixe le choix du joueur — pas de second aller-retour.
      const playFormat = defaultPlayFormat(resource.clubSport?.sport?.key);
      const partners = await this.validatePartners(userId, resource.clubId, resource.clubSport?.sport?.key, format, playFormat, partnerUserIds);

      // Prix du créneau (tarif creux ssi entièrement en heures creuses), puis promotions actives.
      const baseCents = slotPriceCents(
        resource.club.offPeakHours as OffPeakHours | null,
        startTime, endTime, resource.club.timezone,
        Math.round(Number(resource.price) * 100),
        resource.offPeakPrice != null ? Math.round(Number(resource.offPeakPrice) * 100) : null,
      );
      const localDate = DateTime.fromJSDate(startTime, { zone: resource.club.timezone }).toISODate()!;
      const promos = await loadActivePromotions(resource.clubId, localDate);
      const { priceCents } = effectiveSlotPriceCents(baseCents, promos, resourceId, startTime, endTime, resource.club.timezone);
      const totalPrice = new Prisma.Decimal(priceCents).div(100);

      // Résa + lignes participant (organisateur + partenaires) dans une transaction.
      const reservation = await serializableTx(async (tx) => {
        if (waitlist) await prepareWaitlistHold(tx, waitlist, { userId, resourceId, startTime, endTime, priceCents });
        const created = await tx.reservation.create({
          data: {
            resourceId, userId, startTime, endTime, status: 'PENDING', totalPrice, playFormat,
            ...(waitlist ? { waitlistRequestId: waitlist.requestId, createdAt: new Date(waitlist.expiresAt.getTime() - HOLD_EXPIRY_MS) } : {}),
            visibility: visibility === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE',
            targetLevelMin: targetLevelMin ?? null,
            targetLevelMax: targetLevelMax ?? null,
          },
        });
        await tx.reservationParticipant.createMany({
          data: this.participantRows(created.id, userId, partners, priceCents, shareRuleOf(resource, playFormat)),
        });
        // Chacun à son côté déclaré (padel) : sans ça l'organisateur atterrit toujours en G.
        await this.applySidePlacement(tx, created.id, resource.clubSport?.sport?.key, playerCount(format));
        return created;
      });

      this.publishSlotChange(resource.clubId, resourceId, {
        type: 'slot_held',
        resourceId,
        reservationId: reservation.id,
        startTime: startTime.toISOString(),
        endTime: endTime.toISOString(),
        expiresAt: (waitlist?.expiresAt ?? new Date(Date.now() + HOLD_EXPIRY_MS)).toISOString(),
      });

      return reservation;

    } catch (err) {
      if ((err as Error).message !== 'SLOT_NOT_AVAILABLE') {
        await releaseHoldLock(resourceId, startTime, endTime);
      }
      throw err;
    }
  }

  /**
   * Applique les joueurs/visibilité/niveau choisis APRÈS le blocage (modale page unique)
   * sur une réservation encore PENDING. Appelé avant la confirmation/paiement → les
   * participants sont persistés quel que soit le confirmeur (client OU webhook Stripe),
   * sans re-poser le hold (pas de fenêtre de course). Réutilise validatePartners /
   * participantRows. Aucun paiement n'existe encore sur une PENDING → suppression sûre.
   */
  async applyHoldSetup(
    reservationId: string,
    userId: string,
    setup: {
      partnerUserIds?: string[];
      visibility?: 'PRIVATE' | 'PUBLIC';
      targetLevelMin?: number | null;
      targetLevelMax?: number | null;
      teams?: Record<string, number>;
      slots?: Record<string, number>;
      competitive?: boolean;
      matchGender?: OpenMatchGenderValue | null;
      /** Simple ou double, choisi par le joueur (tennis, badminton, pickleball). Absent = inchangé. */
      playFormat?: string;
    },
  ) {
    const reservation = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: {
        resource: {
          select: {
            clubId: true,
            attributes: true,
            clubSport: { select: { sport: { select: { key: true, soldWhole: true } } } },
            club: { select: { levelSystemEnabled: true } },
          },
        },
      },
    });
    if (!reservation)                     throw new Error('RESERVATION_NOT_FOUND');
    if (reservation.userId !== userId)    throw new Error('UNAUTHORIZED');
    if (reservation.status !== 'PENDING') throw new Error('RESERVATION_NOT_PENDING');

    const age = Date.now() - reservation.createdAt.getTime();
    if (age > HOLD_EXPIRY_MS)             throw new Error('RESERVATION_NOT_PENDING');

    // Parties ouvertes : padel ET tennis (`sportHasOpenMatches`) — pas de visibilité PUBLIC
    // ailleurs. ⚠️ Le prédicat n'est PAS `sportHasLevels` : le tennis ouvre des parties sans
    // entrer dans le Glicko. Le code d'erreur historique est conservé, les clients le mappent.
    if (setup.visibility === 'PUBLIC' && !sportHasOpenMatches(reservation.resource.clubSport.sport.key)) {
      throw new Error('OPEN_MATCH_PADEL_ONLY');
    }

    const format = (reservation.resource.attributes as { format?: string } | null)?.format;
    // Le choix simple/double du joueur, validé ; absent = celui posé à la tenue de place.
    const playFormat = setup.playFormat !== undefined
      ? assertPlayFormat(setup.playFormat, reservation.resource.clubSport?.sport?.key, format)
      : reservation.playFormat;
    const capacity = capacityOf(reservation.resource.clubSport?.sport?.key, reservation.resource.attributes, playFormat);
    const partners = await this.validatePartners(userId, reservation.resource.clubId, reservation.resource.clubSport?.sport?.key, format, playFormat, setup.partnerUserIds);
    const priceCents = Math.round(Number(reservation.totalPrice) * 100);
    // ⚠️ TROIS questions distinctes, et elles portaient toutes le même `padelOk` jusqu'au
    // 2026-08-22 (ouverture des parties au tennis) :
    //   • peut-on OUVRIR la partie ? padel ET tennis — tranché par la garde ci-dessus ;
    //   • la fourchette de NIVEAU ? padel SEUL, + le réglage du club (`levelOk`) ;
    //   • le GENRE Féminine/Mixte ? padel SEUL (`genderOk`) : `assertRosterGender` suppose deux
    //     équipes de deux, et « mixte » sur un simple mettrait l'homme et la femme face à face.
    // `levelOk` et `genderOk` interrogent DIRECTEMENT `sportHasLevels` : dérivés du drapeau
    // d'ouverture, le tennis héritait du niveau et du genre en même temps que des parties.
    const sportKeySetup = reservation.resource.clubSport?.sport?.key;
    const levelOk = sportHasLevels(sportKeySetup) && reservation.resource.club.levelSystemEnabled;

    // Genre : conservé uniquement en PUBLIC + padel (indépendant du classement).
    // À la création on valide que le roster (organisateur + partenaires) satisfait la
    // contrainte (Féminine ⇒ tous FEMALE ; Mixte ⇒ sexes renseignés).
    const genderOk = setup.visibility === 'PUBLIC' && sportHasLevels(sportKeySetup);
    const matchGender: OpenMatchGenderValue | null = genderOk ? (setup.matchGender ?? null) : null;
    if (matchGender) {
      const rosterIds = [userId, ...partners];
      const rosterUsers = await prisma.user.findMany({ where: { id: { in: rosterIds } }, select: { id: true, sex: true } });
      const sexById = new Map(rosterUsers.map((u) => [u.id, u.sex]));
      // À la création tous les participants tiennent sur l'équipe 1 (les partenaires seront
      // revalidés à la réorg d'équipes) ; pour WOMEN c'est sans effet.
      assertRosterGender(matchGender, rosterIds.map((id) => ({ sex: sexById.get(id) ?? null, team: 1 as 1 | 2, isOrganizer: id === userId })));
    }

    return serializableTx(async (tx) => {
      await tx.reservationParticipant.deleteMany({ where: { reservationId } });
      await tx.reservationParticipant.createMany({
        data: this.participantRows(reservationId, userId, partners, priceCents, shareRuleOf(reservation.resource, playFormat)),
      });
      // Chacun à son côté déclaré (padel). ⚠️ AVANT la reprise de `setup.teams`/`setup.slots`
      // ci-dessous : un choix explicite de l'organisateur doit pouvoir écraser la préférence,
      // jamais l'inverse.
      await this.applySidePlacement(tx, reservationId, reservation.resource.clubSport?.sport?.key, capacity);
      // Répartition d'équipes (+ place G/D) proposée par l'organisateur À LA CRÉATION :
      // indice d'affichage BEST-EFFORT. À la différence d'applyTeams (strict, throw), on
      // n'exige rien : une map incomplète/malformée ne doit JAMAIS faire échouer
      // la confirmation. On ignore les entrées inconnues/hors {1,2} (resp. hors
      // [0, half[) ; à la lecture, effectiveTeams comble les côtés/places non assignés.
      if (setup.teams || setup.slots) {
        const created = await tx.reservationParticipant.findMany({
          where: { reservationId }, select: { id: true, userId: true },
        });
        const half = Math.max(1, Math.floor(capacity / 2));
        for (const cp of created) {
          const t = setup.teams?.[cp.userId];
          const s = setup.slots?.[cp.userId];
          const data: { team?: number; slot?: number } = {};
          if (t === 1 || t === 2) data.team = t;
          if (typeof s === 'number' && Number.isInteger(s) && s >= 0 && s < half) data.slot = s;
          if (Object.keys(data).length > 0) {
            await tx.reservationParticipant.update({ where: { id: cp.id }, data });
          }
        }
      }
      return tx.reservation.update({
        where: { id: reservationId },
        data: {
          visibility: setup.visibility === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE',
          targetLevelMin: levelOk ? (setup.targetLevelMin ?? null) : null,
          targetLevelMax: levelOk ? (setup.targetLevelMax ?? null) : null,
          competitive: setup.competitive ?? undefined,
          matchGender,
          playFormat,
        },
      });
    });
  }

  async confirmReservation(
    reservationId: string,
    userId: string,
    options?: {
      /**
       * Source prépayée. `scope` dit ce que le joueur règle : sa PART (défaut) ou tout le
       * terrain. ⚠️ `'full'` est refusé sur un carnet (`ENTRIES`) — une entrée vaut une place,
       * « toute la partie » vaudrait 4 entrées, ce qui ne se lit dans aucune pastille.
       */
      paymentSource?: { packageId: string; scope?: 'share' | 'full' } | { subscriptionId: string };
      stripePaymentIntentId?: string;
      stripeSetupIntentId?: string;
      cgvAccepted?: boolean;
      /** Internal worker option. */
      waitlistAutomatic?: boolean;
    },
  ) {
    const reservation = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: {
        resource: {
          select: {
            clubId: true,
            attributes: true, // format (single/double) → capacité pour la part abonnement
            club: {
              select: {
                requireOnlinePayment: true,
                requireCardFingerprint: true,
                stripeAccountId: true,
                offPeakHours: true,
                timezone: true,
              },
            },
            clubSport: { select: { sport: { select: { key: true, soldWhole: true } } } },
          },
        },
      },
    });

    if (!reservation)                     throw new Error('RESERVATION_NOT_FOUND');
    if (reservation.userId !== userId)    throw new Error('UNAUTHORIZED');
    if (reservation.status === 'CONFIRMED' && options?.stripePaymentIntentId) {
      const payment = await prisma.payment.findFirst({
        where: { reservationId, stripePaymentIntentId: options.stripePaymentIntentId, status: 'CAPTURED', method: 'ONLINE' },
        select: { id: true },
      });
      if (payment) return reservation;
    }
    if (reservation.status !== 'PENDING') throw new Error('RESERVATION_NOT_PENDING');

    const age = Date.now() - reservation.createdAt.getTime();
    if (age > HOLD_EXPIRY_MS)             throw new Error('RESERVATION_NOT_PENDING');

    const club = (reservation as any).resource?.club as {
      requireOnlinePayment: boolean;
      requireCardFingerprint: boolean;
      stripeAccountId: string | null;
    } | undefined;

    // Vérifications Stripe (hors transaction — appels HTTP interdits dans $transaction).
    // Un paiement prépayé (paymentSource : carnet/porte-monnaie/abonnement) exempte l'exigence
    // de paiement en ligne — même raisonnement que l'empreinte juste en dessous : l'argent (ou
    // l'engagement d'abonnement) est déjà sécurisé, aucun risque de no-show à couvrir par CB.
    if (club?.requireOnlinePayment && !options?.stripePaymentIntentId && !options?.paymentSource) {
      throw new Error('ONLINE_PAYMENT_REQUIRED');
    }
    // ⚠️ REFONTE (2026-08-12) : `requireCardFingerprint` reste le PORTAIL (un club qui n'a
    // jamais coché ce réglage n'exige toujours rien) — mais l'ancienne exemption « tout
    // `paymentSource` dispense de l'empreinte » se réduit à « seul un prépayé qui règle TOUT
    // (`scope: 'full'`) en dispense ». C'était faux depuis toujours pour l'abonnement, qui n'a
    // jamais couvert que la PART : sur un club exigeant l'empreinte, un abonné réservait 40 €,
    // son abo en couvrait 10, et 30 € restaient dus sans empreinte, sans paiement en ligne et
    // sans relance. Depuis que le porte-monnaie et le carnet règlent aussi une part, l'exemption
    // aurait fait le même trou sur trois moyens au lieu d'un.
    //
    // Deux exemptions LÉGITIMES subsistent, et une seule raison chacune :
    // - un PaymentIntent enregistre la carte du joueur au club (`defaultPaymentMethodId`, posé
    //   une trentaine de lignes plus haut) : elle vaut empreinte par construction, quel que
    //   soit le montant réglé ;
    // - un SetupIntent EST l'empreinte.
    //
    // ⚠️ Club sans compte Stripe : on n'exige pas ce qu'il ne peut pas prendre. Il reste comme
    // avant, et c'est l'écran de succès qui énonce la responsabilité du titulaire.
    const prepaidScope = options?.paymentSource && 'packageId' in options.paymentSource
      ? (options.paymentSource.scope ?? 'share')
      : null;
    const soldeLeTerrain = prepaidScope === 'full';
    const carteEnJeu = !!(options?.stripePaymentIntentId || options?.stripeSetupIntentId);

    if (!soldeLeTerrain && !carteEnJeu && club?.requireCardFingerprint && club?.stripeAccountId) {
      const hasCardOnFile = !!(await prisma.clubStripeCustomer.findUnique({
        where: { clubId_userId: { clubId: reservation.resource.clubId, userId } },
        select: { defaultPaymentMethodId: true },
      }))?.defaultPaymentMethodId;
      if (!hasCardOnFile) throw new Error('CARD_FINGERPRINT_REQUIRED');
    }
    // CGV obligatoires dès qu'une carte est en jeu (PI = paiement, ou SI = empreinte/enregistrement).
    // Pas d'intent = réglé au club (ou solde/carnet) : aucun contrat Stripe, CGV non requises.
    // ⚠️ Même expression que `carteEnJeu` ci-dessus — une seule variable, pas deux noms pour
    // la même chose (trouvé en revue : le risque était qu'un futur ajout d'intent ne mette à
    // jour qu'une des deux copies).
    const hasCardIntent = carteEnJeu;
    if (hasCardIntent && !options?.cgvAccepted && !reservation.cgvAcceptedAt) {
      throw new Error('CGV_NOT_ACCEPTED');
    }
    const cgvAcceptedAt = hasCardIntent
      ? (reservation.cgvAcceptedAt ?? (options?.cgvAccepted ? new Date() : undefined))
      : undefined;
    const cgvRevisionId = cgvAcceptedAt
      ? (reservation.cgvAcceptedAt ? reservation.cgvRevisionId : await this.clubPageService.resolveLegalRevision(reservation.resource.clubId, 'CGV'))
      : undefined;

    let stripePaymentMethodId: string | null = null;
    let chargedCents: number | null = null;
    let chargedFeeCents = 0;

    if (options?.stripePaymentIntentId) {
      // Un identifiant de PaymentIntent ne vaut PREUVE de paiement qu'une fois vérifié
      // auprès de Stripe. La vérification était conditionnée au compte connecté, mais PAS
      // l'écriture du Payment plus bas : sur un club sans Stripe (l'état par défaut), une
      // chaîne inventée suffisait donc à faire apparaître la réservation comme soldée en
      // caisse, au tarif plein, sans qu'un euro ait circulé.
      if (!club?.stripeAccountId) throw new Error('STRIPE_NOT_CONFIGURED');
      const pi = await stripe.paymentIntents.retrieve(
        options.stripePaymentIntentId,
        {},
        { stripeAccount: club.stripeAccountId },
      );
      if (pi.status !== 'succeeded') throw new Error('PAYMENT_NOT_SUCCEEDED');
      // Le PI doit désigner CETTE réservation et CE club (metadata posées par le serveur à
      // la création, cf. stripe.service.ts). Sans ce lien : on paie une part sur un créneau
      // creux, on annule cette résa — le webhook n'en consomme alors pas le PI — et on
      // présente le même identifiant pour confirmer un créneau prime-time.
      if (pi.metadata?.reservationId !== reservationId
        || pi.metadata?.clubId !== reservation.resource.clubId) {
        throw new Error('PAYMENT_INTENT_MISMATCH');
      }
      // Montant réellement encaissé (peut n'être que la part par personne) ; le
      // dû résiduel = totalPrice − Σ paiements capturés est dérivé ailleurs.
      // ⚠️ Part du CLUB seulement : le frais de réservation en ligne Palova (metadata) n'entre
      // jamais dans `Payment.amount` — sinon la caisse, le reste dû et les remboursements le
      // compteraient comme argent du club.
      chargedCents = clubAmountOfIntent(pi);
      chargedFeeCents = feeOfIntent(pi);
      stripePaymentMethodId = typeof pi.payment_method === 'string' ? pi.payment_method : null;
      if (stripePaymentMethodId) {
        await prisma.clubStripeCustomer.updateMany({
          where: { clubId: reservation.resource.clubId, userId },
          data: { defaultPaymentMethodId: stripePaymentMethodId },
        });
      }
    }

    if (options?.stripeSetupIntentId) {
      // Même asymétrie que ci-dessus : un SetupIntent non vérifiable ne doit pas pouvoir
      // faire sauter l'exigence d'empreinte bancaire (test `!options?.stripeSetupIntentId`
      // plus haut), qu'une chaîne inventée satisfaisait sur un club sans compte connecté.
      if (!club?.stripeAccountId) throw new Error('STRIPE_NOT_CONFIGURED');
      const si = await stripe.setupIntents.retrieve(
        options.stripeSetupIntentId,
        {},
        { stripeAccount: club.stripeAccountId },
      );
      if (si.status !== 'succeeded') throw new Error('SETUP_NOT_SUCCEEDED');
      const pmId = typeof si.payment_method === 'string' ? si.payment_method : null;
      if (pmId) {
        await prisma.clubStripeCustomer.updateMany({
          where: { clubId: reservation.resource.clubId, userId },
          data: { defaultPaymentMethodId: pmId },
        });
      }
    }

    let alreadyConfirmed = false;
    const confirmed = await serializableTx(async (tx) => {
      alreadyConfirmed = false;
      const locked = await tx.$queryRaw<any[]>`
        SELECT id, status, resource_id, start_time, end_time
        FROM reservations WHERE id = ${reservationId} FOR UPDATE
      `;

      if (locked[0]?.status === 'CONFIRMED' && options?.stripePaymentIntentId) {
        const payment = await tx.payment.findFirst({
          where: { reservationId, stripePaymentIntentId: options.stripePaymentIntentId, status: 'CAPTURED', method: 'ONLINE' },
          select: { id: true },
        });
        if (payment) {
          alreadyConfirmed = true;
          return tx.reservation.findUniqueOrThrow({ where: { id: reservationId } });
        }
      }
      if (!locked[0] || locked[0].status !== 'PENDING') {
        throw new Error('RESERVATION_NOT_PENDING');
      }

      // Pas de FOR UPDATE ici : illégal sur un agrégat en PostgreSQL, et inutile —
      // l'isolation Serializable protège déjà des conflits fantômes concurrents.
      const conflicts = await tx.$queryRaw<{ count: bigint }[]>`
        SELECT COUNT(*) as count FROM reservations
        WHERE resource_id = ${locked[0].resource_id}
          AND id        != ${reservationId}
          AND status    = 'CONFIRMED'
          AND start_time < ${locked[0].end_time}
          AND end_time   > ${locked[0].start_time}
      `;

      if (Number(conflicts[0].count) > 0) throw new Error('SLOT_NO_LONGER_AVAILABLE');

      // Paiement par carnet / porte-monnaie : consommation dans la MÊME
      // transaction Serializable — solde insuffisant → tout rollback, la
      // résa reste PENDING et payable autrement.
      if (options?.paymentSource && 'packageId' in options.paymentSource) {
        const pkg = await tx.memberPackage.findUnique({ where: { id: options.paymentSource.packageId } });
        if (!pkg || pkg.userId !== userId || pkg.clubId !== reservation.resource.clubId) {
          throw new Error('PACKAGE_NOT_FOUND');
        }
        const scope = options.paymentSource.scope ?? 'share';
        // ⚠️ Une entrée de carnet vaut UNE place : « toute la partie » vaudrait 4 entrées.
        // Refus net plutôt qu'un repli silencieux sur la part — sinon le joueur croit avoir
        // réglé le terrain et découvre le reste dû au comptoir.
        if (scope === 'full' && pkg.kind === 'ENTRIES') throw new Error('VALIDATION_ERROR');

        // ⚠️ Même diviseur que la branche abonnement (plus bas) et que `/stripe/intent` :
        // trois calculs de la part finiraient par diverger sur un arrondi.
        const totalCents = Math.round(Number(reservation.totalPrice) * 100);
        const format = ((reservation as any).resource.attributes as { format?: string } | null)?.format;
        const sportKey = (reservation as any).resource.clubSport?.sport?.key as string | undefined;
        const capacity = capacityFor(sportKey, format, (reservation as any).playFormat);
        const amountCents = scope === 'full' ? totalCents : Math.round(totalCents / shareDivisor(soldWholeOf((reservation as any).resource), capacity));
        const amount = new Prisma.Decimal(amountCents).div(100);

        await PackageService.consume(tx, pkg, amount);
        // Attribue le paiement au participant organisateur (le joueur qui confirme/paie).
        const organizer = await tx.reservationParticipant.findFirst({
          where: { reservationId, isOrganizer: true }, select: { id: true },
        });
        const receiptNo = await PackageService.nextReceiptNo(tx, reservation.resource.clubId);
        await tx.payment.create({
          data: {
            reservationId,
            participantId: organizer?.id ?? null,
            clubId: reservation.resource.clubId,
            amount,
            method: pkg.kind === 'ENTRIES' ? 'PACK_CREDIT' : 'WALLET',
            sourcePackageId: pkg.id,
            receiptNo,
          },
        });
      }

      // Couverture par un abonnement actif : pas de décrément, on enregistre un
      // paiement « sans argent » (method SUBSCRIPTION) qui éteint (INCLUDED) ou
      // réduit (DISCOUNT) le dû. Snapshot lu sur la Subscription (jamais le plan).
      if (options?.paymentSource && 'subscriptionId' in options.paymentSource) {
        const sub = await tx.subscription.findUnique({ where: { id: options.paymentSource.subscriptionId } });
        if (!sub || sub.userId !== userId || sub.clubId !== reservation.resource.clubId
            || !isCovering(sub, new Date())) {
          throw new Error('SUBSCRIPTION_NOT_FOUND');
        }
        const off = (reservation as any).resource.club.offPeakHours as OffPeakHours | null;
        const tz  = (reservation as any).resource.club.timezone as string;
        const sportKey = (reservation as any).resource.clubSport?.sport?.key as string | undefined;
        const isOffPeak = classifySlot(off, reservation.startTime, reservation.endTime, tz) === 'OFF_PEAK';
        // Un abonnement est un avantage PERSONNEL : il ne couvre que la PART du joueur
        // (prix ÷ capacité du terrain), jamais toute la partie. Les autres joueurs règlent
        // leurs parts au club. Miroir de la part « paiement en ligne » (route /stripe/intent)
        // et de la couverture par place du balayage autoApplySubscriptionCoverage.
        const format = ((reservation as any).resource.attributes as { format?: string } | null)?.format;
        const capacity = capacityFor(sportKey, format, (reservation as any).playFormat);
        const dueCents = Math.round(Math.round(Number(reservation.totalPrice) * 100) / shareDivisor(soldWholeOf((reservation as any).resource), capacity));

        const { covered, coverCents } = SubscriptionService.coverageFor(
          { sportKeys: sub.sportKeys, offPeakOnly: sub.offPeakOnly, benefit: sub.benefit, discountPercent: sub.discountPercent },
          { sportKey: sportKey ?? '', isOffPeak, dueCents },
        );
        if (!covered) throw new Error('SUBSCRIPTION_NOT_APPLICABLE');

        // Plafond jour/semaine — comptage MUTUALISÉ (`subscriptionCoverage.ts`) avec le balayage
        // de la caisse et l'arrivée dans une partie ouverte : trois comptages jumeaux auraient
        // divergé, et c'est l'abonné qui paie une divergence de plafond.
        if (await subscriptionCapReached(tx, sub, { startTime: reservation.startTime, timezone: tz, reservationId })) {
          throw new Error('SUBSCRIPTION_CAP_REACHED');
        }

        const organizer = await tx.reservationParticipant.findFirst({
          where: { reservationId, isOrganizer: true }, select: { id: true },
        });
        const receiptNo = await PackageService.nextReceiptNo(tx, reservation.resource.clubId);
        await tx.payment.create({
          data: {
            reservationId,
            participantId: organizer?.id ?? null,
            clubId: reservation.resource.clubId,
            amount: new Prisma.Decimal(coverCents / 100),
            method: 'SUBSCRIPTION',
            sourceSubscriptionId: sub.id,
            receiptNo,
          },
        });
      }

      // Paiement Stripe en ligne — le PI a déjà été vérifié hors transaction.
      // `chargedCents` n'est renseigné QUE par cette branche de vérification : le tester ici
      // garantit qu'aucun Payment ONLINE/CAPTURED ne peut être écrit sur la seule présence
      // d'une chaîne dans le body.
      if (options?.stripePaymentIntentId && chargedCents != null) {
        const organizer = await tx.reservationParticipant.findFirst({
          where: { reservationId, isOrganizer: true }, select: { id: true },
        });
        const receiptNo = await PackageService.nextReceiptNo(tx, reservation.resource.clubId);
        await tx.payment.create({
          data: {
            reservationId,
            participantId: organizer?.id ?? null,
            clubId: reservation.resource.clubId,
            amount: new Prisma.Decimal(chargedCents).div(100),
            method: 'ONLINE',
            status: 'CAPTURED',
            stripePaymentIntentId: options.stripePaymentIntentId,
            stripePaymentMethodId: stripePaymentMethodId ?? undefined,
            receiptNo,
            platformFeeCents: chargedFeeCents || null,
          },
        });
      }

      if (reservation.waitlistRequestId) await confirmWaitlistHold(tx, reservation.waitlistRequestId, userId,
        Math.round(Number(reservation.totalPrice) * 100), options?.waitlistAutomatic === true);
      return tx.reservation.update({
        where: { id: reservationId },
        data:  { status: 'CONFIRMED', ...(cgvAcceptedAt ? { cgvAcceptedAt, cgvRevisionId } : {}) },
      });
    }, { timeout: 10_000 });

    if (alreadyConfirmed) return confirmed;

    await releaseHoldLock(confirmed.resourceId, confirmed.startTime, confirmed.endTime);

    this.publishSlotChange(reservation.resource.clubId, confirmed.resourceId, {
      type: 'slot_confirmed',
      resourceId:    confirmed.resourceId,
      reservationId: confirmed.id,
      startTime:     confirmed.startTime.toISOString(),
      endTime:       confirmed.endTime.toISOString(),
    });

    // Best-effort : la confirmation de réservation elle-même — le seul écrit que le joueur
    // garde de son créneau. ⚠️ A manqué jusqu'au 2026-08-10 : réserver et payer n'envoyait rien.
    this.safeNotify(() => notifyReservationConfirmed(reservationId));
    accessControl.changed(reservationId, { confirmed: true });

    // Best-effort : prévenir les partenaires qu'ils ont été ajoutés à la partie.
    this.safeNotify(() => notifyMatchPartnersInvited(reservationId));

    // Best-effort : à la CONFIRMATION (1er moment où d'autres membres peuvent rejoindre via
    // joinOpenMatch, qui exige status CONFIRMED), proposer la partie ouverte aux membres opt-in
    // « à mon niveau » dont le niveau est dans la fourchette. La fonction s'auto-garde : elle ne
    // fait rien si la résa n'est pas PUBLIC avec fourchette. Jamais d'inscription auto — notif seule.
    // D'abord les alertes horaires (plus spécifiques), puis les propositions « à mon niveau »
    // en excluant ceux déjà prévenus par une alerte (jamais 2 emails pour la même partie).
    let alerted: string[] = [];
    try { alerted = await this.matchAlerts.matchAndNotify(reservationId); }
    catch (err) { console.error('[reservation] matchAndNotify (confirm) échoué', err); }
    this.safeNotify(() => notifyOpenMatchProposed(reservationId, alerted));

    return confirmed;
  }
}
