// ReservationService, maillon « adminParticipants » (découpage du 2026-10-13). Les méthodes sont recopiées
// telles quelles depuis l'ancien `reservation.service.ts` ; la classe publique reste
// `ReservationService`, qui hérite de toute la chaîne. Une méthode nouvelle va dans le maillon
// de son sujet (un maillon ne peut appeler que lui-même et ceux qui le précèdent).
import { Prisma, ReservationType } from '@prisma/client';
import { assertMatchWaitlistAccess, completeMatchWaitlist } from '../waitlist/waitlistAccess';
import { prisma } from '../../db/prisma';
import { slotPriceCents, OffPeakHours } from '../caisse/pricing';
import { capacityOf } from '../../utils/courtType';
import { notifyReservationMemberAssigned } from '../../email/notifications';
import { effectiveTeams, admitToGenderedMatch, type OpenMatchGenderValue } from '../match/matchTeams';
import { splitParticipantPayments } from '../caisse/paymentOwnership';
import { serializableTx } from '../../db/serializable';
import { dueCentsFor } from './reservationPricing';
import { payableCents } from '../match/matchShares';
import { shareRuleOf } from './reservationShared';
import { ReservationHold } from './hold';

export class ReservationAdminParticipants extends ReservationHold {
  /** Change le type d'une réservation (Terrain/Coaching/Tournoi/Événement). Vérifie le club. */
  async setReservationType(reservationId: string, adminClubId: string, type: ReservationType) {
    const reservation = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: { resource: { select: { clubId: true } } },
    });
    if (!reservation)                                throw new Error('RESERVATION_NOT_FOUND');
    if (reservation.resource.clubId !== adminClubId) throw new Error('CLUB_MISMATCH');
    return prisma.reservation.update({ where: { id: reservationId }, data: { type } });
  }

  /** Dû d'une résa en centimes : prix, sinon tarif du terrain (COURT, creux ssi
   * entièrement en heures creuses), sinon 0. Source unique du « montant à régler ». */
  protected effectiveDueCents(
    r: {
      totalPrice: Prisma.Decimal | null; priceSet?: boolean; type: ReservationType;
      startTime: Date; endTime: Date;
      resource?: { price: Prisma.Decimal; offPeakPrice: Prisma.Decimal | null } | null;
    },
    club: { offPeakHours: Prisma.JsonValue | null; timezone: string },
  ): number {
    const cents = (v: unknown) => { const n = Math.round(Number(v) * 100); return Number.isFinite(n) ? n : 0; };
    // ⚠️ La règle vit dans un module PUR (reservationPricing.ts), jumelé au `dueCents` du
    // frontend : `priceSet` y est le seul juge du repli tarif, sans quoi un créneau OFFERT
    // (0 € décidé) se refacturerait tout seul à la lecture. `priceSet` absent = lecture qui ne
    // l'a pas sélectionné → on retombe sur l'historique.
    return dueCentsFor({
      priceSet: r.priceSet === true,
      totalPriceCents: cents(r.totalPrice),
      type: r.type,
      // Terrain ou club non chargé (certaines lectures ne les joignent pas) : aucun tarif à
      // proposer. Le calcul était PARESSEUX avant l'extraction du module pur — il ne l'est plus,
      // donc ces deux lectures doivent être défensives.
      tariffCents: (r.resource?.price != null && club != null)
        ? slotPriceCents(
            club.offPeakHours as OffPeakHours | null,
            r.startTime, r.endTime, club.timezone,
            cents(r.resource.price),
            r.resource.offPeakPrice != null ? cents(r.resource.offPeakPrice) : null,
          )
        : 0,
    });
  }

  /** Sérialise une réservation au format planning/caisse : dueAmount, paidAmount,
   * et le détail par joueur (part / payé / reste). Utilisé par listClubReservations
   * et loadClubReservation pour une forme de sortie identique. */
  protected mapReservation<
    R extends {
      totalPrice: Prisma.Decimal | null; priceSet?: boolean; type: ReservationType;
      startTime: Date; endTime: Date;
      resource: { price: Prisma.Decimal; offPeakPrice: Prisma.Decimal | null };
      payments?: Array<{ amount: Prisma.Decimal; refundedAmount?: Prisma.Decimal; participantId: string | null }>;
      participants?: Array<{ id: string; userId: string; share: Prisma.Decimal; isOrganizer: boolean; user: { firstName: string; lastName: string } }>;
    }
  >(r: R, club: { offPeakHours: Prisma.JsonValue | null; timezone: string }) {
    const cents = (v: unknown) => { const n = Math.round(Number(v) * 100); return Number.isFinite(n) ? n : 0; };
    const p = (r.payments ?? []).reduce(
      (s, x) => s.plus(x.amount).minus(new Prisma.Decimal((x as any).refundedAmount ?? 0)),
      new Prisma.Decimal(0),
    );
    const dueC = this.effectiveDueCents(r, club);
    // Reste dû du TERRAIN, tous moyens et tous payeurs confondus (y compris un encaissement au
    // comptoir sans joueur attaché). C'est le plafond de ce qu'on peut réclamer à qui que ce
    // soit — cf. `payableCents`. Un arrivant sur un terrain déjà soldé ne doit RIEN, même si sa
    // part individuelle reste positive (`share`, elle, n'est jamais réécrite).
    const remainingC = Math.max(0, dueC - cents(p));
    const participants = (r.participants ?? []).map((pp) => {
      const ppPaid = (r.payments ?? [])
        .filter((x) => x.participantId === pp.id)
        .reduce(
          (s, x) => s.plus(x.amount).minus(new Prisma.Decimal((x as any).refundedAmount ?? 0)),
          new Prisma.Decimal(0),
        );
      const shareC = cents(pp.share);
      return {
        id: pp.id, userId: pp.userId, isOrganizer: pp.isOrganizer,
        firstName: pp.user.firstName, lastName: pp.user.lastName,
        share: (shareC / 100).toFixed(2),
        paid: cents(ppPaid) === 0 ? '0.00' : ppPaid.toFixed(2),
        // ⚠️ Plafonné au reste dû du terrain, JAMAIS `share − payé` seul : un arrivant sur un
        // terrain déjà soldé apparaissait devoir sa part, et le club lui courait après.
        outstanding: (payableCents(shareC - cents(ppPaid), remainingC) / 100).toFixed(2),
      };
    });
    return { ...r, paidAmount: p.toFixed(2), dueAmount: (dueC / 100).toFixed(2), participants };
  }

  /** Recharge une réservation seule au format planning/caisse (gardes club/existence).
   * Renvoyé par les endpoints d'encaissement pour que le front fasse setSelected sans recharger. */
  protected async loadClubReservation(reservationId: string, clubId: string) {
    const r = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: {
        resource: { select: { id: true, name: true, price: true, offPeakPrice: true, clubId: true } },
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
    if (!r)                           throw new Error('RESERVATION_NOT_FOUND');
    if (r.resource.clubId !== clubId) throw new Error('CLUB_MISMATCH');
    const club = await prisma.club.findUniqueOrThrow({ where: { id: clubId }, select: { timezone: true, offPeakHours: true } });
    return this.mapReservation(r, club);
  }

  /**
   * (Ré)affecte le joueur principal d'une réservation — action admin au comptoir,
   * pour associer un joueur à l'encaissement. Le joueur doit être membre ACTIF du
   * club. La répartition par joueur se gère via add/removeReservationParticipant.
   * Pas de re-check quota (cohérent avec le bypass admin de adminCreateReservation).
   */
  async assignReservationMember(reservationId: string, clubId: string, memberUserId: string) {
    const reservation = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: { resource: { select: { clubId: true } } },
    });
    if (!reservation)                           throw new Error('RESERVATION_NOT_FOUND');
    if (reservation.resource.clubId !== clubId) throw new Error('CLUB_MISMATCH');

    const membership = await prisma.clubMembership.findUnique({
      where: { userId_clubId: { userId: memberUserId, clubId } },
    });
    if (!membership || membership.status === 'BLOCKED') throw new Error('MEMBER_NOT_FOUND');

    await prisma.reservation.update({ where: { id: reservationId }, data: { userId: memberUserId } });
    // Best-effort : prévenir le membre qu'il a été rattaché à la réservation.
    this.safeNotify(() => notifyReservationMemberAssigned(reservationId, memberUserId));
    // Forme enrichie (resource/user/participants/dueAmount) comme les 3 méthodes sœurs : le front
    // patche l'objet renvoyé tel quel dans la caisse/planning — la ligne brute cassait le rendu
    // (reservation.resource.name sur un objet sans `resource`).
    return this.loadClubReservation(reservationId, clubId);
  }

  /**
   * Cœur partagé d'ajout d'un participant : valide le membre + la capacité et
   * (re)répartit les parts (transaction Serializable). Suppose `reservation` chargée
   * avec resource.{clubId,attributes,price,offPeakPrice,club.{offPeakHours,timezone}}.
   */
  protected async applyAddParticipant(
    reservation: {
      id: string; userId: string | null; type: ReservationType; playFormat: string | null;
      totalPrice: Prisma.Decimal | null; startTime: Date; endTime: Date;
      /** Genre de la partie ouverte (Féminine / Mixte) — la garde d'admission ci-dessous. */
      matchGender?: OpenMatchGenderValue | null;
      resource: {
        clubId: string; attributes: Prisma.JsonValue; price: Prisma.Decimal; offPeakPrice: Prisma.Decimal | null;
        club: { offPeakHours: Prisma.JsonValue | null; timezone: string };
        /** Pour le placement par côté déclaré (padel seulement) — cf. `applySidePlacement`. */
        clubSport: { sport: { key: string; soldWhole?: boolean } } | null;
      };
    },
    memberUserId: string,
    /** Place VISÉE par l'organisateur (tap sur un « + » du mini-terrain). ⚠️ Sur une partie
     *  genrée elle est la RÈGLE, pas une préférence : le genre se juge sur CETTE équipe et le
     *  geste est REFUSÉ s'il n'y a pas sa place (décision d'Emil du 2026-08-19 — placer
     *  l'arrivant en face « pour que ça marche » cachait la règle au lieu de l'enseigner). */
    target?: { team?: 1 | 2; slot?: number },
  ): Promise<void> {
    const membership = await prisma.clubMembership.findUnique({
      where: { userId_clubId: { userId: memberUserId, clubId: reservation.resource.clubId } },
    });
    if (!membership || membership.status === 'BLOCKED') throw new Error('MEMBER_NOT_FOUND');

    // ⚠️ `capacityOf`, JAMAIS `playerCount`, sur ce chemin multi-sports : `playerCount` est de
    // sémantique padel (tout ce qui n'est pas `single` vaut 4) et laissait l'organisateur — ou le
    // comptoir — poser QUATRE joueurs sur un court de tennis, dont le DTO (`mapOwnPlayers`, lui
    // déjà passé à `capacityOf`) et la grille n'annoncent que deux places.
    const max      = capacityOf(reservation.resource.clubSport?.sport?.key, reservation.resource.attributes, reservation.playFormat);
    const dueCents = this.effectiveDueCents(reservation, reservation.resource.club);

    await serializableTx(async (tx) => {
      const existing = await tx.reservationParticipant.findMany({
        where: { reservationId: reservation.id }, orderBy: { joinedAt: 'asc' },
        // `team`/`slot`/`sex` : lus pour la garde de genre juste en dessous — c'est le layout
        // EFFECTIF qui décide, pas la colonne brute.
        select: { id: true, userId: true, isOrganizer: true, team: true, slot: true, user: { select: { sex: true } } },
      });
      if (existing.some((p) => p.userId === memberUserId)) return; // déjà participant → no-op

      // ⚠️ La CAPACITÉ se juge avant le genre : sur un terrain complet, « la partie est
      // complète » est le vrai motif. Sans ce contrôle en amont, la garde de genre parlerait la
      // première et refuserait « une équipe ne peut pas réunir deux joueurs du même sexe » à
      // propos d'un terrain qui n'a de place pour personne. (Son jumeau `addOpenMatchPlayer`
      // teste MATCH_FULL avant le genre, lui aussi.) Les contrôles par branche plus bas
      // restent en place : ils portent chacun leur propre arithmétique.
      if ((existing.length === 0 ? 2 : existing.length + 1) > max) throw new Error('TOO_MANY_PLAYERS');
      await assertMatchWaitlistAccess(tx, reservation.id, memberUserId, max, existing.length);

      // ⚠️ Genre : une partie genrée le reste quand l'organisateur (Mon agenda / écran de
      // succès) ou le comptoir compose lui-même son terrain. Ce chemin ne validait RIEN
      // jusqu'au 2026-08-18, alors que son jumeau `addOpenMatchPlayer` (/parties) refusait déjà
      // le même geste : on pouvait donc poser deux hommes dans l'équipe d'une partie mixte.
      // `genderTeam` = l'équipe que le mixte impose à l'entrant ; elle est ÉCRITE, sinon la
      // lecture le replacerait au remplissage et la garde n'aurait servi à rien.
      let genderTeam: 1 | 2 | null = null;
      const half = Math.max(1, Math.floor(max / 2));
      if (reservation.matchGender) {
        const entrant = await tx.user.findUnique({ where: { id: memberUserId }, select: { sex: true } });
        const layout = effectiveTeams(existing, max).map((p) => ({ team: p.team, sex: p.user?.sex ?? null }));
        // ⚠️ Avec une place visée, le helper VALIDE cette équipe au lieu d'en choisir une :
        // c'est ce qui transforme « je te place en face » en « non, et voici pourquoi ».
        genderTeam = admitToGenderedMatch(
          reservation.matchGender, entrant?.sex ?? null, layout, half, target?.team ?? null,
        );
      }
      // Équipe visée déjà pleine : le dire, plutôt que de laisser la lecture recaser l'arrivant
      // ailleurs sans un mot.
      if (target?.team && effectiveTeams(existing, max).filter((p) => p.team === target.team).length >= half) {
        throw new Error('TEAM_SIDE_FULL');
      }
      const placement: { team?: number; slot?: number } = {};
      const finalTeam = target?.team ?? genderTeam;
      if (finalTeam) placement.team = finalTeam;
      if (target?.slot != null) placement.slot = target.slot;

      if (existing.length === 0) {
        if (!reservation.userId)                 throw new Error('RESERVATION_HAS_NO_MEMBER');
        if (reservation.userId === memberUserId) throw new Error('PARTNER_DUPLICATE');
        if (2 > max)                             throw new Error('TOO_MANY_PLAYERS');
        await tx.reservationParticipant.createMany({
          data: this.participantRows(reservation.id, reservation.userId, [memberUserId], dueCents, shareRuleOf(reservation.resource, reservation.playFormat)),
        });
      } else {
        if (existing.length + 1 > max) throw new Error('TOO_MANY_PLAYERS');
        const organizer  = existing.find((p) => p.isOrganizer) ?? existing[0];
        const partnerIds = [...existing.filter((p) => p.id !== organizer.id).map((p) => p.userId), memberUserId];
        const shares     = this.splitShares(organizer.userId, partnerIds, dueCents, shareRuleOf(reservation.resource, reservation.playFormat));
        const byUser     = new Map(shares.map((s) => [s.userId, s]));
        for (const p of existing) {
          const s = byUser.get(p.userId)!;
          await tx.reservationParticipant.update({ where: { id: p.id }, data: { share: s.share, isOrganizer: s.isOrganizer } });
        }
        const ns = byUser.get(memberUserId)!;
        await tx.reservationParticipant.create({
          data: {
            reservationId: reservation.id, userId: memberUserId, isOrganizer: ns.isOrganizer, share: ns.share,
            ...placement,
          },
        });
      }

      // ⚠️ Les DEUX branches de création doivent placer — d'où le `else` qui a remplacé un
      // `return` anticipé. C'est le chemin du comptoir : celui où le staff compose la partie.
      await this.applySidePlacement(tx, reservation.id, reservation.resource.clubSport?.sport?.key, max);
      await completeMatchWaitlist(tx, reservation.id, memberUserId);
    });
  }

  /**
   * Cœur partagé de retrait d'un participant : recalcule les parts des survivants.
   * Suppose `reservation` chargée avec resource.{price,offPeakPrice,club.{offPeakHours,timezone}}.
   */
  protected async applyRemoveParticipant(
    reservation: {
      id: string; type: ReservationType; totalPrice: Prisma.Decimal | null; startTime: Date; endTime: Date; playFormat: string | null;
      resource: { price: Prisma.Decimal; offPeakPrice: Prisma.Decimal | null; attributes: Prisma.JsonValue; club: { offPeakHours: Prisma.JsonValue | null; timezone: string };
        /** ⚠️ Obligatoire : sans lui, un sport loué en entier retomberait en silence sur un prix partagé. */
        clubSport: { sport: { key: string; soldWhole: boolean } } | null };
    },
    participantId: string,
  ): Promise<void> {
    const dueCents = this.effectiveDueCents(reservation, reservation.resource.club);
    await serializableTx(async (tx) => {
      const existing = await tx.reservationParticipant.findMany({
        where: { reservationId: reservation.id }, orderBy: { joinedAt: 'asc' },
        select: { id: true, userId: true, isOrganizer: true },
      });
      const target = existing.find((p) => p.id === participantId);
      if (!target)                                   throw new Error('PARTICIPANT_NOT_FOUND');
      if (target.isOrganizer && existing.length > 1) throw new Error('CANNOT_REMOVE_ORGANIZER');

      await tx.reservationParticipant.delete({ where: { id: participantId } });
      const remaining = existing.filter((p) => p.id !== participantId);
      if (remaining.length === 0) return;
      const organizer  = remaining.find((p) => p.isOrganizer) ?? remaining[0];
      const partnerIds = remaining.filter((p) => p.id !== organizer.id).map((p) => p.userId);
      const shares     = this.splitShares(organizer.userId, partnerIds, dueCents, shareRuleOf(reservation.resource, reservation.playFormat));
      const byUser     = new Map(shares.map((s) => [s.userId, s]));
      for (const p of remaining) {
        const s = byUser.get(p.userId)!;
        await tx.reservationParticipant.update({ where: { id: p.id }, data: { share: s.share, isOrganizer: s.isOrganizer } });
      }
    });
  }

  /**
   * Ajoute un membre comme participant d'une réservation (répartition du paiement
   * par joueur, au comptoir). Membre ACTIF requis. Part recalculée (égale,
   * l'organisateur garde le reste). Si la résa n'a aucune ligne participant, la
   * première matérialise l'organisateur (membre principal) puis ajoute le membre.
   */
  async addReservationParticipant(reservationId: string, clubId: string, memberUserId: string) {
    const reservation = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: {
        resource: {
          select: {
            clubId: true, attributes: true, price: true, offPeakPrice: true,
            clubSport: { select: { sport: { select: { key: true, soldWhole: true } } } },
            club: { select: { offPeakHours: true, timezone: true } },
          },
        },
      },
    });
    if (!reservation)                           throw new Error('RESERVATION_NOT_FOUND');
    if (reservation.resource.clubId !== clubId) throw new Error('CLUB_MISMATCH');

    await this.applyAddParticipant(reservation, memberUserId);

    // Best-effort : prévenir le membre qu'il a été ajouté à la partie.
    this.safeNotify(() => notifyReservationMemberAssigned(reservationId, memberUserId));
    return this.loadClubReservation(reservationId, clubId);
  }

  /**
   * Retire un participant d'une réservation et recalcule les parts des survivants.
   * On ne peut pas retirer l'organisateur tant qu'il reste d'autres joueurs
   * (CANNOT_REMOVE_ORGANIZER). Les paiements déjà attribués au joueur retiré sont
   * conservés (participantId → null via onDelete: SetNull) : l'argent reste compté.
   */
  async removeReservationParticipant(reservationId: string, clubId: string, participantId: string) {
    const reservation = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: {
        resource: {
          select: { clubId: true, price: true, offPeakPrice: true, attributes: true, clubSport: { select: { sport: { select: { key: true, soldWhole: true } } } }, club: { select: { offPeakHours: true, timezone: true } } },
        },
      },
    });
    if (!reservation)                           throw new Error('RESERVATION_NOT_FOUND');
    if (reservation.resource.clubId !== clubId) throw new Error('CLUB_MISMATCH');

    await this.applyRemoveParticipant(reservation, participantId);
    // Une place vient de se libérer : prévenir les alertes horaires correspondantes.
    this.safeNotify(() => this.matchAlerts.matchAndNotify(reservationId).then(() => undefined));
    return this.loadClubReservation(reservationId, clubId);
  }

  /**
   * Remplace un participant (non-organisateur) par un autre membre, en UNE seule
   * transaction Serializable : supprime l'ancienne ligne (ses paiements deviennent
   * anonymes via onDelete: SetNull — l'argent reste compté sur la résa), crée le
   * nouveau joueur et recalcule les parts. Membre ACTIF requis. On ne change pas
   * l'organisateur par cette voie (réassigner le titulaire via `assignReservationMember`).
   */
  async changeReservationParticipant(reservationId: string, clubId: string, participantId: string, newMemberUserId: string) {
    const reservation = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: {
        resource: {
          select: { clubId: true, attributes: true, price: true, offPeakPrice: true, clubSport: { select: { sport: { select: { key: true, soldWhole: true } } } }, club: { select: { offPeakHours: true, timezone: true } } },
        },
      },
    });
    if (!reservation)                           throw new Error('RESERVATION_NOT_FOUND');
    if (reservation.resource.clubId !== clubId) throw new Error('CLUB_MISMATCH');

    const membership = await prisma.clubMembership.findUnique({
      where: { userId_clubId: { userId: newMemberUserId, clubId } },
    });
    if (!membership || membership.status === 'BLOCKED') throw new Error('MEMBER_NOT_FOUND');

    const dueCents = this.effectiveDueCents(reservation, reservation.resource.club);

    // ── Ce que le joueur remplacé avait payé ─────────────────────────────────────────────
    // ⚠️ L'argent suit la PLACE, l'avantage suit la PERSONNE (`paymentOwnership.ts`). Sans
    // ça, `Payment.participantId` étant en `onDelete: SetNull`, tout ce qu'il avait réglé
    // devenait ORPHELIN : l'argent restait sur la réservation sans être attribué à personne,
    // et la place du remplaçant réapparaissait due alors que le club avait bien encaissé.
    const outgoing = await prisma.reservationParticipant.findUnique({
      where: { id: participantId },
      select: { id: true, isOrganizer: true, payments: { select: { id: true, method: true, amount: true, refundedAmount: true } } },
    });
    if (!outgoing)            throw new Error('PARTICIPANT_NOT_FOUND');
    if (outgoing.isOrganizer) throw new Error('CANNOT_REMOVE_ORGANIZER');
    const { follows, personal } = splitParticipantPayments(outgoing.payments);

    // ⚠️ Les avantages sont rendus AVANT la transaction, jamais après. Si le remplacement
    // échoue ensuite, l'état obtenu est « une place redevenue due » — visible dans la file et
    // rattrapable au comptoir. Rendus après, un échec laisserait une réservation qui PARAÎT
    // payée par un avantage que plus personne ne porte : invisible, donc jamais corrigé.
    // (`RefundService` ouvre sa propre transaction — recrédit de carnet, appel Stripe — et ne
    // peut donc pas être appelé depuis celle qui suit.)
    for (const p of personal) {
      await this.refundService.refund({
        paymentId: p.id, clubId, amount: p.remainingCents / 100,
        reason: 'Joueur remplacé au comptoir',
        feeRefund: 'return', // décision du club : le joueur récupère tout
      });
    }

    await serializableTx(async (tx) => {
      const existing = await tx.reservationParticipant.findMany({
        where: { reservationId }, orderBy: { joinedAt: 'asc' },
        select: { id: true, userId: true, isOrganizer: true, team: true, slot: true, user: { select: { sex: true } } },
      });
      const target = existing.find((p) => p.id === participantId);
      if (!target)                                  throw new Error('PARTICIPANT_NOT_FOUND');
      if (target.isOrganizer)                       throw new Error('CANNOT_REMOVE_ORGANIZER');
      if (target.userId === newMemberUserId)        return;                       // déjà ce joueur → no-op
      if (existing.some((p) => p.userId === newMemberUserId)) throw new Error('PARTNER_DUPLICATE');

      // ⚠️ Genre : le remplaçant hérite de la PLACE du remplacé, il doit donc être admissible
      // SUR CETTE ÉQUIPE — remplacer une joueuse par un homme sur une partie mixte y réunirait
      // deux hommes. On valide contre l'équipe EFFECTIVE (celle qu'on lit à l'écran) et on
      // l'écrit, sinon le `joinedAt` tout frais du remplaçant le ferait dériver ailleurs.
      let inheritedTeam: number | null = target.team;
      if (reservation.matchGender) {
        const maxPlayers = capacityOf(reservation.resource.clubSport?.sport?.key, reservation.resource.attributes, reservation.playFormat);
        const entrant = await tx.user.findUnique({ where: { id: newMemberUserId }, select: { sex: true } });
        const layout = effectiveTeams(existing, maxPlayers);
        const replaced = layout.find((p) => p.id === participantId)!;
        admitToGenderedMatch(
          reservation.matchGender, entrant?.sex ?? null,
          layout.filter((p) => p.id !== participantId).map((p) => ({ team: p.team, sex: p.user?.sex ?? null })),
          Math.max(1, Math.floor(maxPlayers / 2)), replaced.team,
        );
        inheritedTeam = replaced.team;
      }

      await tx.reservationParticipant.delete({ where: { id: participantId } });
      const survivors  = existing.filter((p) => p.id !== participantId);
      const organizer  = survivors.find((p) => p.isOrganizer) ?? survivors[0];
      const partnerIds = [...survivors.filter((p) => p.id !== organizer.id).map((p) => p.userId), newMemberUserId];
      const shares     = this.splitShares(organizer.userId, partnerIds, dueCents, shareRuleOf(reservation.resource, reservation.playFormat));
      const byUser     = new Map(shares.map((s) => [s.userId, s]));
      for (const p of survivors) {
        const s = byUser.get(p.userId)!;
        await tx.reservationParticipant.update({ where: { id: p.id }, data: { share: s.share, isOrganizer: s.isOrganizer } });
      }
      const ns = byUser.get(newMemberUserId)!;
      const created = await tx.reservationParticipant.create({
        data: {
          reservationId, userId: newMemberUserId, isOrganizer: ns.isOrganizer, share: ns.share,
          // ⚠️ Le remplaçant HÉRITE de la place du remplacé — sa propre préférence de côté ne
          // compte pas ici : on ne réarrange pas un terrain déjà composé parce qu'un joueur
          // change. Sans cet héritage, son `joinedAt` plus récent ferait glisser les places de
          // TOUT LE MONDE au prochain rendu (effectiveTeams dérive dans l'ordre d'entrée) :
          // le club remplace un joueur au comptoir et le terrain se recompose tout seul.
          ...(inheritedTeam != null ? { team: inheritedTeam } : {}),
          ...(target.slot != null ? { slot: target.slot } : {}),
        },
      });

      // L'ARGENT suit la place : ce que le remplacé avait réglé en espèces, carte, chèque…
      // reste acquis au club ET attribué à la place, donc à son nouvel occupant. Sans ce
      // recollage, `onDelete: SetNull` en faisait des paiements « réservation » anonymes.
      if (follows.length > 0) {
        await tx.payment.updateMany({
          where: { id: { in: follows.map((p) => p.id) } },
          data: { participantId: created.id },
        });
      }
    });

    this.safeNotify(() => notifyReservationMemberAssigned(reservationId, newMemberUserId));
    return this.loadClubReservation(reservationId, clubId);
  }
}
