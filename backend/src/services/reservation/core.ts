// ReservationService, maillon « core » (découpage du 2026-10-13). Les méthodes sont recopiées
// telles quelles depuis l'ancien `reservation.service.ts` ; la classe publique reste
// `ReservationService`, qui hérite de toute la chaîne. Une méthode nouvelle va dans le maillon
// de son sujet (un maillon ne peut appeler que lui-même et ceux qui le précèdent).
import { Prisma } from '@prisma/client';
import { reportError } from '../../observability/reportError';
import { DateTime } from 'luxon';
import { prisma } from '../../db/prisma';
import { classifySlot, OffPeakHours } from '../caisse/pricing';
import { BookingQuotas, QuotaStatus } from './quotas';
import { maxBookableInstant, BookingReleaseMode } from './booking-window';
import { capacityFor } from '../../utils/courtType';
import { RefundService } from '../caisse/refund.service';
import { RatingService } from '../rating/rating.service';
import { MatchAlertService } from '../alert/matchAlert.service';
import { SlotAlertService } from '../alert/slotAlert.service';
import { effectiveTeams } from '../match/matchTeams';
import { placeBySide } from './sidePlacement';
import { ClubPageService } from '../club/clubPage.service';
import { splitSharesCents } from '../match/matchShares';
import { HOLD_EXPIRY_MS } from './reservationShared';

export class ReservationCore {
  protected refundService = new RefundService();
  protected ratingService = new RatingService();
  protected matchAlerts = new MatchAlertService();
  protected slotAlerts = new SlotAlertService();
  protected clubPageService = new ClubPageService();

  /** Envoi d'email best-effort, fire-and-forget : ne doit jamais retarder la réponse HTTP
   *  (un SMTP lent/injoignable bloquerait sinon toute action pendant plusieurs dizaines de
   *  secondes — un échec est loggé, jamais propagé, ni attendu). */
  protected safeNotify(fn: () => Promise<void>): void {
    try {
      Promise.resolve(fn()).catch((err) => reportError(err, { source: 'safeNotify:reservation' }));
    } catch (err) {
      reportError(err, { source: 'safeNotify:reservation' });
    }
  }

  /**
   * Lignes participant d'une réservation : 10 € PAR PLACE sur un terrain à 40 € pour 4 — prix ÷
   * nombre de places, l'organisateur portant les places vides et le reste au centime (cf.
   * `matchShares.ts`, mode `frozen`).
   *
   * ⚠️ Décision d'Emil du 2026-09-28 : on partageait jusqu'ici entre les joueurs PRÉSENTS. Encaissé
   * au fil des arrivées, le premier payait 20 €, le suivant 13,33 €, le dernier 6,67 € — l'ordre
   * d'arrivée faisait le prix. La part par place ne bouge plus quand un joueur arrive ou part ;
   * c'est aussi ce qu'annonçait déjà « Ma part » au moment de réserver (total ÷ capacité).
   */
  protected splitShares(organizerId: string, partnerIds: string[], priceCents: number, rule: { capacity: number; whole: boolean }) {
    const rows = [{ isOrganizer: true }, ...partnerIds.map(() => ({ isOrganizer: false }))];
    const shares = splitSharesCents(rows, priceCents, { frozen: true, capacity: rule.capacity, whole: rule.whole });
    const dec = (c: number) => new Prisma.Decimal(c).div(100);
    return [
      { userId: organizerId, isOrganizer: true, share: dec(shares[0]) },
      ...partnerIds.map((userId, i) => ({ userId, isOrganizer: false, share: dec(shares[i + 1]) })),
    ];
  }

  protected participantRows(reservationId: string, organizerId: string, partnerIds: string[], priceCents: number, rule: { capacity: number; whole: boolean }) {
    return this.splitShares(organizerId, partnerIds, priceCents, rule).map((row) => ({ reservationId, ...row }));
  }

  /**
   * Écrit `team` + `slot` des participants d'une réservation PADEL d'après le côté de jeu
   * déclaré de chacun (`User.playingSide`). Appelée à la création et à chaque ajout de joueur.
   *
   * ⚠️ ÉCRITURE seulement (invariant de la spec 2026-08-15) : `effectiveTeams` ne connaît jamais
   * les préférences, il ne fait que dériver ce qui n'a pas été écrit. La préférence lue au rendu
   * déplacerait des joueurs dans des parties déjà organisées au moindre changement de profil.
   * ⚠️ Une place DÉJÀ posée n'est jamais redéplacée — sinon un ajout de joueur rebattrait les
   * places que l'organisateur venait d'arranger à la main.
   * ⚠️ Les ÉQUIPES restent celles que la lecture dériverait (ordre d'entrée) : on ne change que
   * la place À L'INTÉRIEUR de l'équipe.
   * ⚠️ No-op hors padel et en padel single (`half < 2` : il n'y a pas de G/D).
   */
  protected async applySidePlacement(
    tx: Prisma.TransactionClient,
    reservationId: string,
    sportKey: string | undefined,
    maxPlayers: number,
  ): Promise<void> {
    const half = Math.max(1, Math.floor(maxPlayers / 2));
    if (sportKey !== 'padel' || half < 2) return;

    const parts = await tx.reservationParticipant.findMany({
      where: { reservationId },
      orderBy: { joinedAt: 'asc' },
      select: { id: true, userId: true, team: true, slot: true, user: { select: { playingSide: true } } },
    });
    if (parts.length === 0) return;

    const layout = effectiveTeams(parts, maxPlayers);
    const teamOf = new Map(layout.map((p) => [p.userId, p.team]));

    for (const team of [1, 2] as const) {
      const rows = parts.filter((p) => teamOf.get(p.userId) === team);
      const taken = rows.map((r) => r.slot).filter((s): s is number => typeof s === 'number');
      const entrants = rows
        .filter((r) => r.slot == null)
        .map((r) => ({ userId: r.userId, side: r.user?.playingSide ?? null }));
      const placed = placeBySide(entrants, half, taken);

      for (const r of rows) {
        if (r.slot != null) continue;      // déjà placé : on n'y touche pas
        const slot = placed[r.userId];
        if (slot === undefined) continue;  // plus de place : la lecture dérivera
        await tx.reservationParticipant.update({ where: { id: r.id }, data: { team, slot } });
      }
    }
  }

  /** Accès de test au placement (le service n'expose rien d'autre de privé). */
  async applySidePlacementForTest(
    tx: Prisma.TransactionClient, reservationId: string, sportKey: string | undefined, maxPlayers: number,
  ): Promise<void> {
    return this.applySidePlacement(tx, reservationId, sportKey, maxPlayers);
  }

  /**
   * Valide les partenaires invités (membres du club uniquement) : pas de doublon ni
   * l'organisateur lui-même (PARTNER_DUPLICATE), capacité du terrain selon son format
   * (TOO_MANY_PLAYERS), tous membres ACTIVE du club (PARTNER_NOT_MEMBER).
   * Renvoie la liste dédoublonnée des partenaires.
   */
  protected async validatePartners(
    organizerId: string, clubId: string, sportKey: string | undefined, format: string | undefined, playFormat: string | null | undefined, partnerUserIds: string[] | undefined,
  ): Promise<string[]> {
    const raw = partnerUserIds ?? [];
    const partners = [...new Set(raw)];
    if (raw.length !== partners.length || partners.includes(organizerId)) {
      throw new Error('PARTNER_DUPLICATE');
    }
    // ⚠️ `capacityFor` et non `playerCount` : sur un court de tennis ce dernier accepte QUATRE
    // joueurs (défaut padel), alors que la partie n'en vend que deux — l'organisateur ajoutait
    // trois partenaires sur une partie à deux places. Identique sur le padel.
    if (1 + partners.length > capacityFor(sportKey, format, playFormat)) throw new Error('TOO_MANY_PLAYERS');
    if (partners.length > 0) {
      const members = await prisma.clubMembership.findMany({
        where: { clubId, status: 'ACTIVE', userId: { in: partners } },
        select: { userId: true },
      });
      if (members.length !== partners.length) throw new Error('PARTNER_NOT_MEMBER');
    }
    return partners;
  }

  /**
   * Gating « membre = peut réserver » + fenêtre de réservation.
   * - Membership BLOCKED → refus (MEMBERSHIP_BLOCKED).
   * - Fenêtre élargie si le membre est abonné (isSubscriber).
   * - Adhésion automatique (ACTIVE) au 1er accès/réservation si absente.
   */
  protected async assertMembershipAndWindow(
    resource: { clubId: string; club: { timezone: string; publicBookingDays: number; memberBookingDays: number; bookingReleaseMode: BookingReleaseMode; publicReleaseHour: number; memberReleaseHour: number } },
    userId: string,
    startTime: Date,
  ): Promise<{ isSubscriber: boolean }> {
    const where = { userId_clubId: { userId, clubId: resource.clubId } };
    const membership = await prisma.clubMembership.findUnique({ where });
    if (membership?.status === 'BLOCKED') throw new Error('MEMBERSHIP_BLOCKED');

    const isSubscriber = membership?.isSubscriber ?? false;
    const windowDays  = isSubscriber ? resource.club.memberBookingDays : resource.club.publicBookingDays;
    const releaseHour = isSubscriber ? resource.club.memberReleaseHour  : resource.club.publicReleaseHour;
    const tz = resource.club.timezone;
    const now = DateTime.now().setZone(tz);
    const maxInstant = maxBookableInstant(now, windowDays, resource.club.bookingReleaseMode, releaseHour);
    const startLocal = DateTime.fromJSDate(startTime).setZone(tz);
    if (startLocal > maxInstant) throw new Error('BOOKING_TOO_FAR');

    if (!membership) {
      await prisma.clubMembership.create({ data: { userId, clubId: resource.clubId } });
    }
    return { isSubscriber };
  }

  /**
   * Quotas de réservations COURT choisis par le club (Club.bookingQuotas).
   * Classe du créneau via classifySlot (creux ssi 100 % des minutes en creuses) ;
   * comptage des résas actives du joueur dans le club (CONFIRMED + PENDING
   * récentes, même filtre que les conflits). UPCOMING = à venir ; WEEKLY =
   * semaine calendaire lun-dim du créneau, fuseau club (résas passées incluses).
   * `excludeReservationId` : la résa déplacée ne compte pas contre elle-même.
   * NB : check hors transaction — deux holds simultanés peuvent dépasser de 1 (accepté).
   */
  protected async assertQuota(
    club: { timezone: string; offPeakHours: unknown; bookingQuotas: unknown },
    clubId: string,
    userId: string,
    isSubscriber: boolean,
    startTime: Date,
    endTime: Date,
    excludeReservationId?: string,
  ) {
    const quotas = club.bookingQuotas as BookingQuotas | null;
    if (!quotas) return;

    const off = club.offPeakHours as OffPeakHours | null;
    const tz = club.timezone;
    const cls = classifySlot(off, startTime, endTime, tz);
    const limits = isSubscriber ? quotas.subscriber : quotas.nonSubscriber;
    const limit = cls === 'OFF_PEAK' ? limits?.offPeak : limits?.peak;
    if (limit == null) return;
    const errCode = cls === 'OFF_PEAK' ? 'QUOTA_OFFPEAK_REACHED' : 'QUOTA_PEAK_REACHED';
    if (limit === 0) throw new Error(errCode);

    const window = this.quotaWindow(quotas.model, startTime, tz);
    const counts = await this.countActiveByClass(off, tz, clubId, userId, window, excludeReservationId);
    if (counts[cls] >= limit) throw new Error(errCode);
  }

  /** Fenêtre de comptage d'un quota : semaine calendaire du `ref` (WEEKLY) ou futur (UPCOMING). */
  protected quotaWindow(model: 'UPCOMING' | 'WEEKLY', ref: Date, tz: string): Prisma.DateTimeFilter {
    if (model === 'WEEKLY') {
      const weekStart = DateTime.fromJSDate(ref).setZone(tz).startOf('week'); // Luxon : lundi
      return { gte: weekStart.toJSDate(), lt: weekStart.plus({ days: 7 }).toJSDate() };
    }
    return { gt: new Date() };
  }

  /**
   * Compte les résas COURT actives du joueur (CONFIRMED + PENDING < 5 min, même filtre
   * que les conflits) dans une fenêtre, ventilées par classe d'heures. Source unique de
   * vérité partagée par l'enforcement (assertQuota) et l'affichage (getMyQuotaStatus).
   */
  protected async countActiveByClass(
    off: OffPeakHours | null,
    tz: string,
    clubId: string,
    userId: string,
    window: Prisma.DateTimeFilter,
    excludeReservationId?: string,
  ): Promise<{ PEAK: number; OFF_PEAK: number }> {
    const holdExpiryCutoff = new Date(Date.now() - HOLD_EXPIRY_MS);
    const existing = await prisma.reservation.findMany({
      where: {
        userId,
        type: 'COURT',
        resource: { clubId },
        ...(excludeReservationId ? { id: { not: excludeReservationId } } : {}),
        OR: [
          { status: 'CONFIRMED' },
          { status: 'PENDING', createdAt: { gt: holdExpiryCutoff } },
        ],
        startTime: window,
      },
      select: { startTime: true, endTime: true },
    });
    const counts = { PEAK: 0, OFF_PEAK: 0 };
    for (const r of existing) counts[classifySlot(off, r.startTime, r.endTime, tz)]++;
    return counts;
  }

  /**
   * État des quotas du joueur sur ce club, pour affichage (« 3/5 cette semaine »).
   * null si le club n'a pas de quotas ou si toutes les limites du joueur sont illimitées.
   * Pas de membership → non-abonné (comme l'enforcement, qui crée le membership à la volée).
   */
  async getMyQuotaStatus(slug: string, userId: string): Promise<QuotaStatus | null> {
    const club = await prisma.club.findUnique({
      where: { slug },
      select: { id: true, status: true, timezone: true, offPeakHours: true, bookingQuotas: true },
    });
    if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');

    const quotas = club.bookingQuotas as BookingQuotas | null;
    if (!quotas) return null;

    const membership = await prisma.clubMembership.findUnique({
      where: { userId_clubId: { userId, clubId: club.id } },
      select: { isSubscriber: true },
    });
    const limits = membership?.isSubscriber ? quotas.subscriber : quotas.nonSubscriber;
    if (limits.peak == null && limits.offPeak == null) return null;

    const off = club.offPeakHours as OffPeakHours | null;
    const window = this.quotaWindow(quotas.model, new Date(), club.timezone);
    const counts = await this.countActiveByClass(off, club.timezone, club.id, userId, window);

    return {
      model: quotas.model,
      peak: limits.peak == null ? null : { used: counts.PEAK, limit: limits.peak },
      offPeak: limits.offPeak == null ? null : { used: counts.OFF_PEAK, limit: limits.offPeak },
    };
  }
}
