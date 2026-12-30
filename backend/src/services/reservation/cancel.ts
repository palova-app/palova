// ReservationService, maillon « cancel » (découpage du 2026-10-13). Les méthodes sont recopiées
// telles quelles depuis l'ancien `reservation.service.ts` ; la classe publique reste
// `ReservationService`, qui hérite de toute la chaîne. Une méthode nouvelle va dans le maillon
// de son sujet (un maillon ne peut appeler que lui-même et ceux qui le précèdent).
import { prisma } from '../../db/prisma';
import { SSEService, SSEEvent } from '../infra/sse.service';
import { notifyReservationRefunded, notifyReservationCancelled, notifyActivityCancelledByClub } from '../../email/notifications';
import { invalidateClubAvailability } from './availabilityCache';
import { releaseHoldLock } from './holdLock';
import { ReservationCore } from './core';
import { accessControl } from '../access/accessControl.service';

export class ReservationCancel extends ReservationCore {
  /**
   * Effets de bord communs à toute annulation : passage en CANCELLED,
   * suppression du lock Redis, et broadcast SSE slot_released.
   */
  /** Refuse l'action si on est à moins de `cutoffHours` du début (cutoff 0 = autorisé jusqu'au début). */
  protected assertWithinCutoff(startTime: Date, cutoffHours: number, errorCode: string): void {
    const deadline = startTime.getTime() - Math.max(0, cutoffHours) * 3_600_000;
    if (Date.now() > deadline) throw new Error(errorCode);
  }

  /**
   * Publication d'un changement de disponibilité : purge du micro-cache PUIS
   * émission de l'événement — par terrain (page /courts/[id]) ET par club
   * (grille Réserver en direct). L'ordre invalidation → broadcast est un
   * invariant : un client qui refetch en réaction doit trouver le cache frais.
   */
  protected publishSlotChange(clubId: string, resourceId: string, event: SSEEvent): void {
    invalidateClubAvailability(clubId);
    const sse = SSEService.getInstance();
    sse.broadcast(resourceId, event);
    sse.broadcastClub(clubId, event);
  }

  /**
   * Annulation unitaire MUTUALISÉE : joueur, club et fermeture de compte passent tous par ici.
   * C'est pour ça que l'alerte de créneau est posée à cet endroit, et non chez les appelants —
   * la fermeture de compte est ainsi couverte sans y penser.
   *
   * ⚠️ `status` est OBLIGATOIRE : seul un créneau CONFIRMED redevenu libre déclenche l'alerte.
   * Un hold PENDING abandonné n'avait jamais été vendu (et expire en continu) ; l'annoncer
   * enverrait une salve pour un créneau qui n'a jamais été en danger. Le rendre obligatoire
   * fait porter la garantie au compilateur plutôt qu'à la mémoire du prochain développeur.
   */
  protected async performCancel(
    reservation: {
      id: string; resourceId: string; startTime: Date; endTime: Date;
      status: string; userId?: string | null;
      resource: { clubId: string };
    },
    cancelledByUserId?: string | null,
  ) {
    const cancelled = await prisma.reservation.update({
      where: { id: reservation.id },
      data:  { status: 'CANCELLED', cancelledAt: new Date() },
    });

    await releaseHoldLock(reservation.resourceId, reservation.startTime, reservation.endTime);

    this.publishSlotChange(reservation.resource.clubId, reservation.resourceId, {
      type: 'slot_released',
      resourceId:    reservation.resourceId,
      reservationId: cancelled.id,
      startTime:     reservation.startTime.toISOString(),
      endTime:       reservation.endTime.toISOString(),
    });

    if (reservation.status === 'CONFIRMED') {
      accessControl.changed(reservation.id); // le code de porte cesse d'ouvrir
      this.safeNotify(async () => {
        await this.slotAlerts.notifyFreedSlots(
          reservation.resource.clubId,
          [{ resourceId: reservation.resourceId, startTime: reservation.startTime, endTime: reservation.endTime }],
          { excludeUserIds: [reservation.userId, cancelledByUserId] },
        );
      });
    }

    return cancelled;
  }

  /**
   * Remboursement automatique à l'annulation. DEUX populations, pas une : la politique du
   * club (option + fenêtre `cancellationCutoffHours`) gouverne l'argent de CELUI QUI ANNULE
   * (l'organisateur). Les joueurs qui avaient rejoint la partie et payé leur part en ligne
   * n'ont rien décidé : ils sont remboursés dans TOUS les cas, sinon annuler tardivement
   * reviendrait à garder l'argent de tiers. Renvoie le détail des remboursements (vide si
   * rien à rembourser).
   *
   * ⚠️ `recipientUserId` porte le VRAI destinataire de CHAQUE remboursement — le joueur dont
   * c'était la part, jamais le créateur de la partie par défaut. Sans lui, `notifyReservationRefunded`
   * n'avait que le titulaire de la réservation et lui envoyait « vous avez été remboursé » pour
   * l'argent d'un tiers, pendant que le joueur réellement remboursé n'était prévenu de rien.
   * `null` = paiement de l'organisateur (ou anonyme) → le titulaire.
   */
  protected async autoRefundOnCancel(
    reservationId: string,
    clubId: string,
    startTime: Date,
    club: { cancellationCutoffHours: number; refundOnCancelWithinCutoff: boolean },
    opts?: { alwaysRefund?: boolean; byClub?: boolean },
  ): Promise<Array<{ paymentId: string; amount: string; method: string; recipientUserId: string | null }>> {
    // `alwaysRefund` : le club retire le court pour SON usage (un tournoi qui bloque les
    // terrains). Le joueur n'a rien décidé — la politique d'annulation tardive, qui gouverne
    // l'argent de CELUI QUI ANNULE, ne s'applique pas. Même raisonnement que les participants
    // d'une partie ouverte, remboursés dans tous les cas.
    const dansLaFenetre = opts?.alwaysRefund === true || (club.refundOnCancelWithinCutoff
      && Date.now() <= startTime.getTime() - Math.max(0, club.cancellationCutoffHours) * 3_600_000);

    const cents = (v: unknown) => { const n = Math.round(Number(v) * 100); return Number.isFinite(n) ? n : 0; };
    // ?? [] : jamais `undefined` en vrai Prisma (`findMany` renvoie toujours un tableau) — c'est
    // pour les tests existants d'annulation qui ne mockent pas ce `findMany` (avant Task 19, un
    // retour précoce sur la politique du club l'évitait ; ce n'est plus le cas).
    const payments = (await prisma.payment.findMany({
      where: { reservationId, status: { in: ['CAPTURED', 'PARTIALLY_REFUNDED'] }, method: { notIn: ['MEMBER', 'SUBSCRIPTION'] } },
      select: { id: true, amount: true, refundedAmount: true, method: true, participantId: true },
    })) ?? [];
    if (payments.length === 0) return [];

    // Toujours nécessaire dès qu'un paiement est attribué à un joueur précis (`participantId`) :
    // pas seulement pour savoir qui rembourser (hors fenêtre), mais aussi pour savoir à QUI
    // adresser la notification — y compris dans la fenêtre, où tout le monde est remboursé.
    let participantsById = new Map<string, { isOrganizer: boolean; userId: string }>();
    if (payments.some((p) => p.participantId)) {
      const participants = await prisma.reservationParticipant.findMany({
        where: { reservationId }, select: { id: true, isOrganizer: true, userId: true },
      });
      participantsById = new Map(participants.map((p) => [p.id, { isOrganizer: p.isOrganizer, userId: p.userId }]));
    }

    const refunded: Array<{ paymentId: string; amount: string; method: string; recipientUserId: string | null }> = [];
    for (const p of payments) {
      const info = p.participantId ? participantsById.get(p.participantId) : undefined;
      const estParticipant = !!info && !info.isOrganizer;
      // Hors fenêtre (ou politique off) : seul un participant (pas l'organisateur) est
      // remboursé — c'est sa part à lui qui a été prise sans qu'il annule quoi que ce soit.
      if (!estParticipant && !dansLaFenetre) continue;

      const refundableCents = cents(p.amount) - cents(p.refundedAmount);
      if (refundableCents <= 0) continue;
      // Best-effort : l'annulation est DÉJÀ committée. Un remboursement qui échoue
      // (course avec le bouton « Rembourser » manuel, erreur transitoire…) ne doit
      // pas faire échouer l'annulation — le club a le remboursement manuel en repli.
      try {
        await this.refundService.refund({
          paymentId: p.id, clubId, amount: refundableCents / 100,
          reason: 'Annulation de la réservation', method: p.method,
          // Frais de réservation en ligne : gardé seulement quand c'est le payeur lui-même qui
          // annule (l'organisateur, sur son propre paiement). Un participant n'a rien décidé ;
          // une annulation par le club non plus.
          feeRefund: opts?.byClub || opts?.alwaysRefund || estParticipant ? 'return' : 'keep',
        });
        refunded.push({
          paymentId: p.id, amount: (refundableCents / 100).toFixed(2), method: p.method,
          recipientUserId: estParticipant ? info!.userId : null,
        });
      } catch (err) {
        console.error('[reservation] remboursement auto échoué', { paymentId: p.id, err });
      }
    }
    return refunded;
  }

  /**
   * Annule toutes les réservations À VENIR dont l'utilisateur est organisateur
   * (suppression de compte). Bypass volontaire du délai d'annulation. Réutilise
   * `performCancel` (libère le verrou Redis + SSE slot_released). Pas de remboursement
   * auto ici (le club garde le remboursement manuel). Renvoie le nombre annulé.
   */
  async cancelFutureReservationsForUser(userId: string): Promise<number> {
    const future = await prisma.reservation.findMany({
      where: { userId, status: { in: ['CONFIRMED', 'PENDING'] }, startTime: { gt: new Date() } },
      select: {
        id: true, resourceId: true, startTime: true, endTime: true, status: true, userId: true,
        resource: { select: { clubId: true } },
      },
    });
    for (const r of future) {
      await this.performCancel(r, userId);
    }
    return future.length;
  }

  async cancelReservation(reservationId: string, userId: string) {
    const reservation = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: {
        resource: { select: { clubId: true, club: { select: { cancellationCutoffHours: true, refundOnCancelWithinCutoff: true } } } },
        lesson: { select: { id: true } },
      },
    });

    if (!reservation)                       throw new Error('RESERVATION_NOT_FOUND');
    if (reservation.userId !== userId)      throw new Error('UNAUTHORIZED');
    if (reservation.status === 'CANCELLED') throw new Error('ALREADY_CANCELLED');
    // La fenêtre d'annulation ne concerne QUE les réservations confirmées (interdit d'annuler
    // une vraie résa trop proche du début). Un hold PENDING = blocage transitoire du tunnel de
    // réservation : l'abandonner doit TOUJOURS libérer le créneau, même s'il commence bientôt.
    if (reservation.status === 'CONFIRMED') {
      this.assertWithinCutoff(reservation.startTime, reservation.resource.club.cancellationCutoffHours, 'CANCELLATION_TOO_LATE');
    }

    const cancelled = await this.performCancel(reservation, userId);
    const refunded = await this.autoRefundOnCancel(
      reservationId, reservation.resource.clubId, reservation.startTime, reservation.resource.club,
    );
    if (refunded.length) this.safeNotify(() => notifyReservationRefunded(reservationId, refunded));
    // Un hold abandonné dans le tunnel n'a jamais été annoncé à personne : rien à démentir aux
    // partenaires déjà choisis (ils recevraient « annulée » pour une partie jamais confirmée).
    if (reservation.status === 'CONFIRMED') this.safeNotify(() => notifyReservationCancelled(reservationId, userId));
    if (reservation.lesson?.id) {
      this.safeNotify(() => notifyActivityCancelledByClub('lesson', reservation.lesson!.id));
    }
    return { ...cancelled, refunded };
  }

  /** Annulation par un gestionnaire : n'importe quelle résa d'une ressource de SON club. */
  async adminCancelReservation(
    reservationId: string,
    adminClubId: string,
    opts?: { alwaysRefund?: boolean },
  ) {
    const reservation = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: {
        resource: { select: { clubId: true, club: { select: { cancellationCutoffHours: true, refundOnCancelWithinCutoff: true } } } },
        lesson: { select: { id: true } },
      },
    });

    if (!reservation)                                throw new Error('RESERVATION_NOT_FOUND');
    if (reservation.resource.clubId !== adminClubId) throw new Error('CLUB_MISMATCH');
    if (reservation.status === 'CANCELLED')          throw new Error('ALREADY_CANCELLED');

    const cancelled = await this.performCancel(reservation);
    const refunded = await this.autoRefundOnCancel(
      reservationId, reservation.resource.clubId, reservation.startTime, reservation.resource.club,
      { ...opts, byClub: true },
    );
    if (refunded.length) this.safeNotify(() => notifyReservationRefunded(reservationId, refunded));
    this.safeNotify(() => notifyReservationCancelled(reservationId));
    if (reservation.lesson?.id) {
      this.safeNotify(() => notifyActivityCancelledByClub('lesson', reservation.lesson!.id));
    }
    return { ...cancelled, refunded };
  }
}
