// ReservationService, maillon « payments » (découpage du 2026-10-13). Les méthodes sont recopiées
// telles quelles depuis l'ancien `reservation.service.ts` ; la classe publique reste
// `ReservationService`, qui hérite de toute la chaîne. Une méthode nouvelle va dans le maillon
// de son sujet (un maillon ne peut appeler que lui-même et ceux qui le précèdent).
import { Prisma } from '@prisma/client';
import { DateTime } from 'luxon';
import { prisma } from '../../db/prisma';
import { PackageService } from '../caisse/package.service';
import { serializableTx } from '../../db/serializable';
import { noShowChargeable } from './noShow';
import { courtDueCentsOf } from './reservationShared';
import { ReservationListings } from './listings';

export class ReservationPayments extends ReservationListings {
  /**
   * Reste dû sur le TERRAIN en centimes (dû − encaissé, net des remboursements, planché à 0).
   * Plafond du débit d'absence : le club est créancier du terrain, jamais davantage.
   */
  async outstandingCourtCents(reservationId: string, clubId: string): Promise<number> {
    const reservation = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: {
        resource: {
          select: {
            clubId: true, price: true, offPeakPrice: true,
            club: { select: { offPeakHours: true, timezone: true } },
          },
        },
      },
    });
    if (!reservation)                                throw new Error('RESERVATION_NOT_FOUND');
    if (reservation.resource.clubId !== clubId)      throw new Error('CLUB_MISMATCH');

    const cents = (v: unknown) => { const n = Math.round(Number(v) * 100); return Number.isFinite(n) ? n : 0; };
    const [paidAgg, refundAgg] = await Promise.all([
      prisma.payment.aggregate({ _sum: { amount: true }, where: { reservationId } }),
      prisma.refund.aggregate({ _sum: { amount: true }, where: { payment: { reservationId } } }),
    ]);
    const netPaidCents = cents(paidAgg._sum.amount) - cents(refundAgg._sum.amount);
    return Math.max(0, courtDueCentsOf(reservation) - netPaidCents);
  }

  /**
   * Les absences facturables des `days` derniers jours : combien, et à partir de quand.
   *
   * ⚠️ C'est la DÉTECTION, la moitié qui manquait au débit d'absence : le geste existait, mais
   * rien ne disait au club qu'il y avait quelque chose à facturer — le « reste dû » du tableau
   * de bord ne parle QUE d'aujourd'hui, donc une absence d'hier était invisible pour toujours.
   * Le club devait s'en souvenir seul et revenir sur la bonne journée du planning.
   *
   * ⚠️ Mêmes trois conditions que le bouton, dans le même ordre : empreinte bancaire,
   * `noShowChargeable`, et un reste dû STRICTEMENT positif (un terrain déjà payé n'est pas une
   * absence à facturer — le joueur a payé, il n'est simplement pas venu).
   */
  async noShowBacklog(clubId: string, days = 14): Promise<{ count: number; oldestDate: string | null }> {
    const now = new Date();
    const club = await prisma.club.findUniqueOrThrow({
      where: { id: clubId },
      select: { timezone: true, cancellationCutoffHours: true },
    });

    const reservations = await prisma.reservation.findMany({
      where: {
        resource: { clubId },
        startTime: { gte: new Date(now.getTime() - Math.max(1, days) * 86_400_000), lte: now },
        status: { in: ['CONFIRMED', 'CANCELLED'] },
      },
      select: {
        id: true, status: true, startTime: true, endTime: true, cancelledAt: true,
        type: true, totalPrice: true,
        resource: {
          select: {
            price: true, offPeakPrice: true,
            club: { select: { offPeakHours: true, timezone: true } },
          },
        },
        participants: { where: { isOrganizer: true }, select: { userId: true }, take: 1 },
        payments: { select: { amount: true, refundedAmount: true } },
      },
    });

    const candidates = reservations.filter((r) => noShowChargeable(r, club.cancellationCutoffHours, now));
    if (candidates.length === 0) return { count: 0, oldestDate: null };

    const organizerIds = candidates
      .map((r) => r.participants[0]?.userId)
      .filter((id): id is string => id != null);
    const withFingerprint = organizerIds.length > 0
      ? await prisma.clubStripeCustomer.findMany({
          where: { clubId, userId: { in: organizerIds }, defaultPaymentMethodId: { not: null } },
          select: { userId: true },
        })
      : [];
    const fingerprintSet = new Set(withFingerprint.map((f) => f.userId));

    const cents = (v: unknown) => { const n = Math.round(Number(v) * 100); return Number.isFinite(n) ? n : 0; };
    const billable = candidates.filter((r) => {
      const organizerUserId = r.participants[0]?.userId;
      if (!organizerUserId || !fingerprintSet.has(organizerUserId)) return false;
      const netPaid = r.payments.reduce((sum, p) => sum + cents(p.amount) - cents(p.refundedAmount), 0);
      return courtDueCentsOf(r) - netPaid > 0;
    });

    if (billable.length === 0) return { count: 0, oldestDate: null };
    const oldest = billable.reduce((a, b) => (a.startTime <= b.startTime ? a : b));
    return {
      count: billable.length,
      // Date LOCALE du club : elle sert à ouvrir la bonne journée, pas à horodater.
      oldestDate: DateTime.fromJSDate(oldest.startTime).setZone(club.timezone).toISODate(),
    };
  }

  /**
   * Encaissement manuel sur une réservation (vérifie le club).
   * Plafond : le total encaissé ne peut pas dépasser le prix de la résa —
   * ou, pour une résa COURT sans prix, le tarif du terrain (heures pleines/creuses).
   * VOUCHER : référence optionnelle, statut « à rembourser ».
   * PACK_CREDIT / WALLET : consomme le package du joueur (décrément conditionnel)
   * et crée le paiement dans la même transaction.
   */
  async addPayment(params: {
    reservationId: string;
    clubId: string;
    amount: number;
    method?: string;
    payerName?: string;
    note?: string;
    sourcePackageId?: string;
    voucherRef?: string;
    voucherIssuer?: string;
    participantId?: string;
    createdByUserId?: string;
    /** Montant TAPÉ au comptoir : un joueur peut régler plus que sa part (« je paie 12 au lieu de
     *  10 »), les autres places se partagent le reste. ⚠️ Lève le plafond de la PART seulement —
     *  celui du TERRAIN tient toujours (jamais de trop-perçu). */
    overShare?: boolean;
  }) {
    if (!(typeof params.amount === 'number') || isNaN(params.amount) || params.amount <= 0) {
      throw new Error('VALIDATION_ERROR');
    }
    const reservation = await prisma.reservation.findUnique({
      where: { id: params.reservationId },
      include: {
        resource: {
          select: {
            clubId: true, price: true, offPeakPrice: true,
            club: { select: { offPeakHours: true, timezone: true } },
          },
        },
      },
    });
    if (!reservation)                                  throw new Error('RESERVATION_NOT_FOUND');
    if (reservation.resource.clubId !== params.clubId) throw new Error('CLUB_MISMATCH');

    const methods = ['CASH', 'CARD', 'TRANSFER', 'ONLINE', 'OTHER', 'VOUCHER', 'CHEQUE', 'CLUB', 'PACK_CREDIT', 'WALLET', 'MEMBER'];
    const method = (methods.includes(params.method ?? '') ? params.method : 'CASH') as
      'CASH' | 'CARD' | 'TRANSFER' | 'ONLINE' | 'OTHER' | 'VOUCHER' | 'CHEQUE' | 'CLUB' | 'PACK_CREDIT' | 'WALLET' | 'MEMBER';

    const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

    // Montant dû du TERRAIN en centimes : prix de la résa, sinon prix du créneau au tarif
    // du terrain (creux ssi entièrement en heures creuses) pour un créneau COURT.
    // ⚠️ Calcul PARTAGÉ avec le débit d'absence (cf. `courtDueCentsOf`) : un plafond qui
    // diverge, c'est un trop-perçu refusé ici et accepté là-bas.
    const courtDueCents = courtDueCentsOf(reservation);

    // Paiement attribué à un joueur (participantId) : dû = sa part ; le solde prépayé
    // doit appartenir à CE joueur. Sinon (participantId absent) : paiement « résa » global.
    let participant: { id: string; userId: string } | null = null;
    let dueCents = courtDueCents;
    if (params.participantId) {
      const p = await prisma.reservationParticipant.findUnique({
        where: { id: params.participantId },
        select: { id: true, reservationId: true, userId: true, share: true },
      });
      if (!p || p.reservationId !== params.reservationId) throw new Error('PARTICIPANT_NOT_FOUND');
      participant = { id: p.id, userId: p.userId };
      dueCents = Math.round(num(p.share) * 100);
    }
    const amountCents = Math.round(params.amount * 100);
    // Re-lit le total payé dans la transaction (Serializable) pour bloquer deux encaissements concurrents.
    // ⚠️ DEUX plafonds pour un paiement attribué à un joueur, et le second est le vrai : sa PART
    // (`share`, jamais réécrite) et le prix du TERRAIN. Le club est créancier du terrain, pas de
    // la somme des parts — sur le seul plafond de la part, un terrain déjà soldé par
    // l'organisateur laissait quand même encaisser la part d'un arrivant, exactement le
    // trop-perçu que `payableCents` empêche partout ailleurs (grille, join, caisse).
    // ⚠️ Deux codes DISTINCTS, parce que le comptoir doit lire la bonne raison : dépasser la part
    // du joueur (`PAYMENT_EXCEEDS_DUE`) et dépasser le prix du terrain
    // (`PAYMENT_EXCEEDS_RESERVATION_DUE`) n'appellent pas le même geste. Un seul code faisait
    // afficher « le montant dépasse la part du joueur » alors que sa part était juste et que
    // c'était le terrain qui était déjà soldé — le caissier corrigeait le montant en boucle.
    const scopes: Array<{ where: Prisma.PaymentWhereInput; dueCents: number; code: string }> = [
      { where: { reservationId: params.reservationId }, dueCents: courtDueCents, code: participant ? 'PAYMENT_EXCEEDS_RESERVATION_DUE' : 'PAYMENT_EXCEEDS_DUE' },
    ];
    if (participant && !params.overShare) scopes.unshift({ where: { participantId: participant.id }, dueCents, code: 'PAYMENT_EXCEEDS_DUE' });
    const assertNotOverpaid = async (tx: Prisma.TransactionClient) => {
      for (const scope of scopes) {
        if (scope.dueCents <= 0) continue;
        const [paidAgg, refundAgg] = await Promise.all([
          tx.payment.aggregate({ _sum: { amount: true }, where: scope.where }),
          tx.refund.aggregate({ _sum: { amount: true }, where: { payment: scope.where } }),
        ]);
        const paidCents = Math.round(num(paidAgg._sum.amount) * 100) - Math.round(num(refundAgg._sum.amount) * 100);
        if (paidCents + amountCents > scope.dueCents) throw new Error(scope.code);
      }
    };

    const base = {
      reservationId: params.reservationId,
      participantId: params.participantId ?? null,
      clubId: params.clubId,
      amount: new Prisma.Decimal(params.amount),
      method,
      payerName: params.payerName?.trim() || null,
      note: params.note?.trim() || null,
      voucherRef:    method === 'VOUCHER' ? params.voucherRef?.trim() || null : null,
      voucherIssuer: method === 'VOUCHER' ? params.voucherIssuer?.trim() || null : null,
      voucherStatus: method === 'VOUCHER' ? ('PENDING_REIMBURSEMENT' as const) : null,
      createdByUserId: params.createdByUserId ?? null,
    };

    if (method !== 'PACK_CREDIT' && method !== 'WALLET') {
      return serializableTx(async (tx) => {
        await assertNotOverpaid(tx);
        const receiptNo = await PackageService.nextReceiptNo(tx, params.clubId);
        return tx.payment.create({ data: { ...base, receiptNo } });
      });
    }

    // Paiement par solde prépayé : le package doit appartenir au joueur de la résa.
    if (!params.sourcePackageId) throw new Error('VALIDATION_ERROR');
    const pkg = await prisma.memberPackage.findUnique({ where: { id: params.sourcePackageId } });
    const expectedUserId = participant ? participant.userId : reservation.userId;
    if (!pkg || pkg.clubId !== params.clubId)                    throw new Error('PACKAGE_NOT_FOUND');
    if (expectedUserId && pkg.userId !== expectedUserId)         throw new Error('PACKAGE_NOT_FOUND');
    if ((method === 'PACK_CREDIT') !== (pkg.kind === 'ENTRIES')) throw new Error('VALIDATION_ERROR');

    return serializableTx(async (tx) => {
      await assertNotOverpaid(tx);
      await PackageService.consume(tx, pkg, new Prisma.Decimal(params.amount));
      const receiptNo = await PackageService.nextReceiptNo(tx, params.clubId);
      return tx.payment.create({ data: { ...base, sourcePackageId: pkg.id, receiptNo } });
    });
  }
}
