// ReservationService, maillon « series » (découpage du 2026-10-13). Les méthodes sont recopiées
// telles quelles depuis l'ancien `reservation.service.ts` ; la classe publique reste
// `ReservationService`, qui hérite de toute la chaîne. Une méthode nouvelle va dans le maillon
// de son sujet (un maillon ne peut appeler que lui-même et ceux qui le précèdent).
import { Prisma, ReservationType } from '@prisma/client';
import { DateTime } from 'luxon';
import { weeklyOccurrences, seriesOccurrences, ExclusionPeriod, assertValidExclusionPeriod, type SeriesPlan, type SeriesFreq } from './recurrence';
import { buildSeriesPreview, type SeriesPreview } from './seriesPreview';
import { prisma } from '../../db/prisma';
import { OCCUPANT_SELECT, occupantWhere, type OccupantRow } from './slotOccupants';
import { serializableTx } from '../../db/serializable';
import { releaseHoldLock } from './holdLock';
import { WeeklyHours } from './openingHours';
import { HOLD_EXPIRY_MS } from './reservationShared';
import { ReservationAdminCreate } from './adminCreate';

export class ReservationSeries extends ReservationAdminCreate {
  /**
   * Création d'une SÉRIE récurrente hebdo par un gestionnaire (tous types). Génère une
   * Reservation CONFIRMED par occurrence (totalPrice 0, userId null), liée par seriesId.
   * Les créneaux déjà occupés sont SAUTÉS et remontés dans `skipped` (un conflit isolé
   * ne bloque pas la série). Lot 1 : pas de Lesson ni de params cours (Lot 2).
   */
  /**
   * Ce qu'une série VA produire, date par date — sans rien écrire.
   *
   * ⚠️ Il remplace l'`alert()` d'après-coup (« 3 ignorée(s) ») qui ne disait ni lesquelles ni
   * pourquoi, et n'offrait rien à arbitrer : on créait à l'aveugle puis on constatait.
   * ⚠️ Les occurrences viennent du MÊME moteur que la création (`seriesOccurrences`) et les
   * occupants de la MÊME lecture que le multi-terrains (`occupantWhere`) — un aperçu qui
   * calculerait de son côté serait le jumeau divergent de ce qu'on écrit ensuite.
   */
  async adminPreviewSeries(params: {
    clubId: string;
    resourceId: string;
    plan: Omit<SeriesPlan, 'tz'>;
  }): Promise<SeriesPreview> {
    const resource = await prisma.resource.findUnique({
      where: { id: params.resourceId },
      select: {
        clubId: true, openHour: true, closeHour: true, weeklyHours: true,
        club: { select: { timezone: true, weeklyHours: true } },
      },
    });
    if (!resource) throw new Error('RESOURCE_NOT_FOUND');
    if (resource.clubId !== params.clubId) throw new Error('CLUB_MISMATCH');

    const plan: SeriesPlan = { ...params.plan, tz: resource.club.timezone };
    // Lève VALIDATION_ERROR / SERIES_TOO_LONG AVANT toute lecture d'occupants.
    const { occurrences } = seriesOccurrences(plan);
    const minStart = occurrences.reduce((a, o) => (o.startUtc < a ? o.startUtc : a), occurrences[0].startUtc);
    const maxEnd = occurrences.reduce((a, o) => (o.endUtc > a ? o.endUtc : a), occurrences[0].endUtc);

    // UNE requête pour toute l'étendue de la série, jamais une par occurrence.
    const occupants = await prisma.reservation.findMany({
      where: occupantWhere([params.resourceId], minStart, maxEnd),
      select: OCCUPANT_SELECT,
    });

    return buildSeriesPreview({
      plan,
      resourceId: params.resourceId,
      occupants: occupants as unknown as OccupantRow[],
      clubWeekly: (resource.club.weeklyHours ?? null) as WeeklyHours | null,
      resourceWeekly: (resource.weeklyHours ?? null) as WeeklyHours | null,
      legacyHours: { openHour: Number(resource.openHour), closeHour: Number(resource.closeHour) },
    });
  }

  async adminCreateSeries(params: {
    clubId: string;
    resourceId: string;
    type: ReservationType;
    title?: string;
    /**
     * Le rythme. Absent = WEEKLY à un seul jour, exactement le comportement d'avant : les
     * appelants historiques (blocage de terrains d'une épreuve, animations récurrentes) ne
     * passent que `weekday` et ne doivent rien changer.
     */
    freq?: SeriesFreq;
    /** Les jours cochés (Luxon 1..7). Absent = `[weekday]`. */
    weekdays?: number[];
    /** Fin par NOMBRE de séances — prend le pas sur `endDate` quand il est posé. */
    endCount?: number;
    /** Dates décochées à la main dans l'aperçu — sautées comme une exclusion. */
    skipDates?: string[];
    /** Titulaire de la série : la location fixe à l'année. Reporté sur CHAQUE séance. */
    memberUserId?: string;
    /** Prix d'UNE séance. Exclusif avec `free`, même règle que la création unitaire. */
    price?: number;
    /** Séance OFFERTE : 0 € DÉCIDÉ + motif écrit dans la note interne. */
    free?: { reason: string };
    /** Note interne reportée sur chaque séance. */
    notes?: string;
    weekday: number;
    startLocal: string;   // "HH:mm"
    durationMin: number;
    startDate: string;    // "YYYY-MM-DD"
    endDate: string;      // "YYYY-MM-DD"
    excludedPeriods?: ExclusionPeriod[];
    // Épreuve RÉCURRENTE (lot 2, terrains bloqués) : posé sur la ReservationSeries créée.
    eventSeriesId?: string;
    // Épreuve RÉCURRENTE (lot 2) : appelée par occurrence, pose `eventId` sur la réservation
    // créée si elle rend un id — c'est ce qui permet à UNE semaine d'être annulée/libérée
    // indépendamment des autres (le mécanisme existe déjà, câblé sur `Reservation.eventId`).
    // `undefined` par défaut : aucun appelant existant n'est concerné.
    resolveEventId?: (occurrenceStartUtc: Date) => string | null;
    lessonParams?: {
      coachId: string;
      capacity: number;
      lessonKind: 'INDIVIDUAL' | 'COLLECTIVE';
      allowSelfEnroll: boolean;
      enrollmentMode: 'SERIES' | 'PER_SESSION';
    };
  }): Promise<{ seriesId: string; created: number; skipped: Array<{ start: string; reason: string }> }> {
    const resource = await prisma.resource.findUnique({
      where: { id: params.resourceId },
      select: { clubId: true, club: { select: { timezone: true } } },
    });
    if (!resource)                          throw new Error('RESOURCE_NOT_FOUND');
    if (resource.clubId !== params.clubId)  throw new Error('CLUB_MISMATCH');

    if (params.lessonParams) {
      if (params.type !== 'COACHING') throw new Error('VALIDATION_ERROR');
      if (params.lessonParams.capacity < 1) throw new Error('VALIDATION_ERROR');
    }

    const excludedPeriods = params.excludedPeriods ?? [];

    // « Offert » et un prix sont deux réponses à la même question — même refus que la création
    // unitaire, pour que les deux chemins ne divergent pas sur une saisie incohérente.
    if (params.free && params.price !== undefined) throw new Error('VALIDATION_ERROR');
    if (params.free && !params.free.reason?.trim()) throw new Error('VALIDATION_ERROR');
    if (params.price !== undefined && (Number.isNaN(params.price) || params.price < 0)) throw new Error('VALIDATION_ERROR');

    // Le titulaire doit être ADHÉRENT du club, comme pour une réservation isolée.
    if (params.memberUserId) {
      const membership = await prisma.clubMembership.findUnique({
        where: { userId_clubId: { userId: params.memberUserId, clubId: params.clubId } },
      });
      if (!membership) throw new Error('VALIDATION_ERROR');
    }

    // ⚠️ Les jours vivent dans `weekdays` ; `weekday` n'est plus qu'une écriture DÉRIVÉE.
    const weekdays = params.weekdays?.length ? [...new Set(params.weekdays)].sort((a, b) => a - b) : [params.weekday];
    const freq: SeriesFreq = params.freq ?? 'WEEKLY';

    // Calcule les occurrences AVANT toute écriture (lève VALIDATION_ERROR / SERIES_TOO_LONG).
    // ⚠️ `seriesOccurrences` est le moteur UNIQUE : l'aperçu que le club vient de lire et ce
    // qu'on écrit ici doivent sortir du même calcul, sinon il décoche une date et on en crée
    // une autre.
    const { occurrences, excludedDates: skippedDates } = seriesOccurrences({
      freq, weekdays, startLocal: params.startLocal, durationMin: params.durationMin,
      startDate: params.startDate, tz: resource.club.timezone,
      end: params.endCount != null
        ? { mode: 'COUNT', count: params.endCount }
        : { mode: 'DATE', date: params.endDate },
      excludedPeriods, skipDates: params.skipDates,
    });

    // ⚠️ `endDate` reste la vérité de « jusqu'où va la série » : l'annulation et les exclusions
    // la lisent. Une fin par NOMBRE la DÉRIVE de la dernière occurrence réellement calculée —
    // sans ça, une série « 12 séances » porterait une date de fin qui ne veut rien dire.
    const lastLocal = DateTime.fromJSDate(occurrences[occurrences.length - 1].startUtc, { zone: resource.club.timezone });
    const effectiveEndDate = params.endCount != null ? lastLocal.toISODate()! : params.endDate;

    // Même règle que la création unitaire : `priceSet` dit que le prix a été DÉCIDÉ, et le motif
    // d'une séance offerte vit dans la note interne — pas une colonne de plus pour une phrase.
    const priceSet = params.free != null || params.price !== undefined;
    const totalPrice = new Prisma.Decimal(params.free ? 0 : (params.price ?? 0));
    const seriesNotes = [
      params.free ? `Offert — ${params.free.reason.trim()}` : null,
      params.notes?.trim() || null,
    ].filter(Boolean).join(' · ') || null;

    const title = params.title?.trim() || null;
    const holdExpiryCutoff = new Date(Date.now() - HOLD_EXPIRY_MS);

    const { seriesId, createdList, skipped } = await serializableTx(async (tx) => {
      const series = await tx.reservationSeries.create({
        data: {
          clubId: params.clubId,
          resourceId: params.resourceId,
          type: params.type,
          title,
          weekday: weekdays[0], // ⚠️ DÉRIVÉ de `weekdays`, jamais saisi à part : la colonne survit, elle n'est plus lue.
          freq,
          weekdays,
          ...(params.endCount != null ? { endCount: params.endCount } : {}),
          ...(params.memberUserId ? { userId: params.memberUserId } : {}),
          totalPrice,
          priceSet,
          notes: seriesNotes,
          startLocal: params.startLocal,
          durationMin: params.durationMin,
          startDate: new Date(`${params.startDate}T00:00:00.000Z`),
          endDate:   new Date(`${effectiveEndDate}T00:00:00.000Z`),
          excludedDates: excludedPeriods as unknown as Prisma.InputJsonValue,
          ...(params.eventSeriesId ? { eventSeriesId: params.eventSeriesId } : {}),
          ...(params.lessonParams ? {
            coachId: params.lessonParams.coachId,
            capacity: params.lessonParams.capacity,
            lessonKind: params.lessonParams.lessonKind,
            allowSelfEnroll: params.lessonParams.allowSelfEnroll,
            enrollmentMode: params.lessonParams.enrollmentMode,
          } : {}),
        },
      });

      const createdList: Array<{ id: string; startUtc: Date; endUtc: Date }> = [];
      const skipped: Array<{ start: string; reason: string }> = [];

      for (const occ of occurrences) {
        const conflicts = await tx.reservation.count({
          where: {
            resourceId: params.resourceId,
            OR: [
              { status: 'CONFIRMED' },
              { status: 'PENDING', createdAt: { gt: holdExpiryCutoff } },
            ],
            startTime: { lt: occ.endUtc },
            endTime:   { gt: occ.startUtc },
          },
        });
        if (conflicts > 0) {
          skipped.push({ start: occ.startUtc.toISOString(), reason: 'SLOT_NOT_AVAILABLE' });
          continue;
        }
        const eventId = params.resolveEventId?.(occ.startUtc) ?? null;
        const created = await tx.reservation.create({
          data: {
            resourceId: params.resourceId,
            // ⚠️ La série porte enfin un TITULAIRE, un PRIX et une NOTE : c'est la « location
            // fixe à l'année ». Avant, chaque séance naissait sans titulaire et à 0 € — donc
            // invisible à la caisse, et rattachée à personne.
            userId: params.memberUserId ?? null,
            startTime: occ.startUtc,
            endTime: occ.endUtc,
            status: 'CONFIRMED',
            type: params.type,
            title,
            totalPrice,
            priceSet,
            notes: seriesNotes,
            seriesId: series.id,
            ...(eventId ? { eventId } : {}),
          },
        });
        createdList.push({ id: created.id, startUtc: occ.startUtc, endUtc: occ.endUtc });
        if (params.lessonParams) {
          await tx.lesson.create({ data: {
            reservationId: created.id,
            clubId: params.clubId,
            coachId: params.lessonParams.coachId,
            capacity: params.lessonParams.capacity,
            lessonKind: params.lessonParams.lessonKind,
            allowSelfEnroll: params.lessonParams.allowSelfEnroll,
            seriesId: series.id,
          } });
        }
      }

      return { seriesId: series.id, createdList, skipped };
    }, { timeout: 20_000 });

    // SSE après commit : les vues live des autres clients se mettent à jour.
    for (const r of createdList) {
      this.publishSlotChange(params.clubId, params.resourceId, {
        type: 'slot_confirmed',
        resourceId: params.resourceId,
        reservationId: r.id,
        startTime: r.startUtc.toISOString(),
        endTime: r.endUtc.toISOString(),
      });
    }

    // Dates exclues (période) fusionnées dans skipped — format "YYYY-MM-DD" sans horodatage
    // (contrairement à SLOT_NOT_AVAILABLE) puisqu'aucune heure n'a été calculée pour ces jours.
    const allSkipped = [...skipped, ...skippedDates.map((d) => ({ start: d, reason: 'EXCLUDED_PERIOD' }))];

    return { seriesId, created: createdList.length, skipped: allSkipped };
  }

  /**
   * Prolonge une série : recalcule weeklyOccurrences sur toute la fenêtre startDate..newEndDate
   * et ne crée que les occurrences postérieures à la dernière déjà existante (évite les
   * doublons). Plafond 60 occurrences AU TOTAL sur la série (existantes + delta) — MIROIR de
   * `EventService.adminExtendSeries`, même plafond en dur (cf. ce fichier pour le pourquoi).
   */
  async adminExtendSeries(
    seriesId: string,
    clubId: string,
    newEndDate: string,
    resolveEventId?: (occurrenceStartUtc: Date) => string | null,
  ): Promise<{ created: number; skipped: Array<{ start: string; reason: string }> }> {
    const series = await prisma.reservationSeries.findUnique({ where: { id: seriesId } });
    if (!series) throw new Error('SERIES_NOT_FOUND');
    if (series.clubId !== clubId) throw new Error('CLUB_MISMATCH');
    if (series.cancelledAt) throw new Error('SERIES_CANCELLED');

    const resource = await prisma.resource.findUnique({
      where: { id: series.resourceId }, select: { clubId: true, club: { select: { timezone: true } } },
    });
    if (!resource) throw new Error('RESOURCE_NOT_FOUND');

    const excludedPeriods = (series.excludedDates as unknown as ExclusionPeriod[]) ?? [];
    const startDateStr = series.startDate.toISOString().slice(0, 10);
    const { occurrences } = weeklyOccurrences({
      weekday: series.weekday, startLocal: series.startLocal, durationMin: series.durationMin,
      startDate: startDateStr, endDate: newEndDate, tz: resource.club.timezone,
      excludedPeriods,
    });

    const last = await prisma.reservation.findFirst({
      where: { seriesId }, orderBy: { startTime: 'desc' }, select: { startTime: true },
    });
    const delta = last ? occurrences.filter((o) => o.startUtc > last.startTime) : occurrences;

    const existingCount = await prisma.reservation.count({ where: { seriesId } });
    if (existingCount + delta.length > 60) throw new Error('SERIES_TOO_LONG');

    const holdExpiryCutoff = new Date(Date.now() - HOLD_EXPIRY_MS);
    const { createdList, skipped } = await serializableTx(async (tx) => {
      const createdList: Array<{ id: string; startUtc: Date; endUtc: Date }> = [];
      const skipped: Array<{ start: string; reason: string }> = [];

      for (const occ of delta) {
        const conflicts = await tx.reservation.count({
          where: {
            resourceId: series.resourceId,
            OR: [
              { status: 'CONFIRMED' },
              { status: 'PENDING', createdAt: { gt: holdExpiryCutoff } },
            ],
            startTime: { lt: occ.endUtc },
            endTime:   { gt: occ.startUtc },
          },
        });
        if (conflicts > 0) {
          skipped.push({ start: occ.startUtc.toISOString(), reason: 'SLOT_NOT_AVAILABLE' });
          continue;
        }
        const eventId = resolveEventId?.(occ.startUtc) ?? null;
        const created = await tx.reservation.create({
          data: {
            resourceId: series.resourceId,
            userId: null,
            startTime: occ.startUtc,
            endTime: occ.endUtc,
            status: 'CONFIRMED',
            type: series.type,
            title: series.title,
            totalPrice: new Prisma.Decimal(0),
            seriesId: series.id,
            ...(eventId ? { eventId } : {}),
          },
        });
        createdList.push({ id: created.id, startUtc: occ.startUtc, endUtc: occ.endUtc });
      }

      await tx.reservationSeries.update({ where: { id: seriesId }, data: { endDate: new Date(`${newEndDate}T00:00:00.000Z`) } });
      return { createdList, skipped };
    }, { timeout: 20_000 });

    for (const r of createdList) {
      this.publishSlotChange(clubId, series.resourceId, {
        type: 'slot_confirmed',
        resourceId: series.resourceId,
        reservationId: r.id,
        startTime: r.startUtc.toISOString(),
        endTime: r.endUtc.toISOString(),
      });
    }

    return { created: createdList.length, skipped };
  }

  /**
   * Annulation d'une série par un gestionnaire : passe en CANCELLED toutes les occurrences
   * FUTURES (startTime > maintenant) encore actives, conserve le passé, clôt la série
   * (cancelledAt). Libère les locks Redis + SSE slot_released par occurrence. Vérifie le club.
   */
  async adminCancelSeries(seriesId: string, adminClubId: string): Promise<{ cancelled: number }> {
    const series = await prisma.reservationSeries.findUnique({
      where: { id: seriesId },
      select: { id: true, clubId: true },
    });
    if (!series)                          throw new Error('SERIES_NOT_FOUND');
    if (series.clubId !== adminClubId)    throw new Error('CLUB_MISMATCH');

    const now = new Date();
    const future = await prisma.reservation.findMany({
      where: { seriesId, status: { not: 'CANCELLED' }, startTime: { gt: now } },
      select: { id: true, resourceId: true, startTime: true, endTime: true, status: true },
    });

    await prisma.$transaction(async (tx) => {
      await tx.reservation.updateMany({
        where: { seriesId, status: { not: 'CANCELLED' }, startTime: { gt: now } },
        data: { status: 'CANCELLED', cancelledAt: now },
      });
      await tx.reservationSeries.update({ where: { id: seriesId }, data: { cancelledAt: now } });
    });

    for (const r of future) {
      await releaseHoldLock(r.resourceId, r.startTime, r.endTime);
      this.publishSlotChange(series.clubId, r.resourceId, {
        type: 'slot_released',
        resourceId: r.resourceId,
        reservationId: r.id,
        startTime: r.startTime.toISOString(),
        endTime: r.endTime.toISOString(),
      });
    }

    // UN message listant les créneaux, jamais un par occurrence : une série en libère trente.
    this.safeNotify(async () => {
      await this.slotAlerts.notifyFreedSlots(
        series.clubId,
        future.filter((r) => r.status === 'CONFIRMED')
          .map((r) => ({ resourceId: r.resourceId, startTime: r.startTime, endTime: r.endTime })),
      );
    });

    return { cancelled: future.length };
  }

  /**
   * Ajoute une période d'exclusion à une série existante (mémorisée sur la série) et annule
   * immédiatement les réservations FUTURES déjà créées qui tombent dedans — même mécanique que
   * adminCancelSeries (verrou Redis + SSE slot_released), bornée à la fenêtre de la période.
   * Pas de retrait de période.
   */
  async adminAddExclusionPeriod(seriesId: string, clubId: string, period: ExclusionPeriod): Promise<{ cancelled: number }> {
    const series = await prisma.reservationSeries.findUnique({ where: { id: seriesId } });
    if (!series) throw new Error('SERIES_NOT_FOUND');
    if (series.clubId !== clubId) throw new Error('CLUB_MISMATCH');
    if (series.cancelledAt) throw new Error('SERIES_CANCELLED');
    assertValidExclusionPeriod(period);

    const resource = await prisma.resource.findUnique({
      where: { id: series.resourceId }, select: { club: { select: { timezone: true } } },
    });
    if (!resource) throw new Error('RESOURCE_NOT_FOUND');

    // Lecture-modification-écriture non verrouillée : deux appels concurrents sur la même
    // série peuvent se marcher dessus (l'un des deux ajouts se perd). Accepté — action admin
    // rare et récupérable (il suffit de rajouter la période), pas le chemin réservation.
    //
    // Pas de transaction entre la persistance de la période et l'annulation des réservations :
    // un crash entre les deux laisse la période enregistrée mais des réservations pas encore
    // annulées. Auto-réparable au prochain appel (le déduplicateur ci-dessus laisse la scan
    // d'annulation se relancer normalement) — accepté pour la même raison que ci-dessus.
    const existing = (series.excludedDates as unknown as ExclusionPeriod[]) ?? [];
    const alreadyStored = existing.some((p) => p.start === period.start && p.end === period.end);
    if (!alreadyStored) {
      await prisma.reservationSeries.update({
        where: { id: seriesId },
        data: { excludedDates: [...existing, period] as unknown as Prisma.InputJsonValue },
      });
    }

    const startBound = DateTime.fromISO(period.start, { zone: resource.club.timezone }).startOf('day').toUTC().toJSDate();
    const endBound = DateTime.fromISO(period.end, { zone: resource.club.timezone }).endOf('day').toUTC().toJSDate();
    const now = new Date();
    const future = await prisma.reservation.findMany({
      where: { seriesId, status: { not: 'CANCELLED' }, startTime: { gt: now, gte: startBound, lte: endBound } },
      select: { id: true, resourceId: true, startTime: true, endTime: true, status: true },
    });

    if (future.length > 0) {
      await prisma.reservation.updateMany({
        where: { id: { in: future.map((r) => r.id) }, status: { not: 'CANCELLED' } },
        data: { status: 'CANCELLED', cancelledAt: now },
      });
    }

    for (const r of future) {
      await releaseHoldLock(r.resourceId, r.startTime, r.endTime);
      this.publishSlotChange(series.clubId, r.resourceId, {
        type: 'slot_released',
        resourceId: r.resourceId,
        reservationId: r.id,
        startTime: r.startTime.toISOString(),
        endTime: r.endTime.toISOString(),
      });
    }

    // Même forme qu'une annulation de série : un lot de créneaux, donc UN message.
    this.safeNotify(async () => {
      await this.slotAlerts.notifyFreedSlots(
        clubId,
        future.filter((r) => r.status === 'CONFIRMED')
          .map((r) => ({ resourceId: r.resourceId, startTime: r.startTime, endTime: r.endTime })),
      );
    });

    return { cancelled: future.length };
  }

  /** Détail minimal d'une série pour alimenter le dialog de gestion (périodes déjà exclues). */
  async adminGetSeriesDetail(seriesId: string, clubId: string): Promise<{ excludedDates: ExclusionPeriod[] }> {
    const series = await prisma.reservationSeries.findUnique({ where: { id: seriesId }, select: { clubId: true, excludedDates: true } });
    if (!series) throw new Error('SERIES_NOT_FOUND');
    if (series.clubId !== clubId) throw new Error('CLUB_MISMATCH');
    return { excludedDates: (series.excludedDates as unknown as ExclusionPeriod[]) ?? [] };
  }
}
