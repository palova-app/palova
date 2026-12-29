import { Prisma, ReservationType } from '@prisma/client';
import { DateTime } from 'luxon';
import { prisma } from '../../db/prisma';
import { serializableTx } from '../../db/serializable';
import { reportError } from '../../observability/reportError';
import { SSEService, SSEEvent } from '../infra/sse.service';
import { SlotAlertService } from '../alert/slotAlert.service';
import { invalidateClubAvailability } from './availabilityCache';
import { blockWindows, hostDays, defaultWindow, durationBetween } from './courtBlocks';
import { ReservationService } from './reservation.service';
import {
  OCCUPANT_SELECT, occupantWhere, toSlotConflict, findOccupant, type SlotConflict,
} from './slotOccupants';

export type BlockHost = { kind: 'tournament'; id: string } | { kind: 'event'; id: string };

/**
 * ⚠️ Alias, pas une deuxième définition : la forme d'un conflit de créneau vit dans
 * `slotOccupants.ts`, partagée avec la création multi-terrains du planning. C'est le MÊME
 * écran qui les affiche (`CourtBlocksConflicts`), deux formes divergeraient.
 */
export type CourtBlockConflict = SlotConflict;

export interface CourtBlockResult {
  created: number;
  requested: number;
  blocks: Array<{ id: string; resourceId: string; startTime: string; endTime: string }>;
  conflicts: CourtBlockConflict[];
}

export interface CourtBlockSeriesResult {
  createdSeries: Array<{
    resourceId: string;
    seriesId: string;
    created: number;
    skipped: Array<{ start: string; reason: string }>;
  }>;
}

/** État courant des blocages d'une épreuve — tout est DÉRIVÉ des réservations par le serveur. */
export interface CourtBlockView {
  /** Terrains actuellement bloqués, dédoublonnés, dans l'ordre de leur premier blocage. */
  resourceIds: string[];
  fromHm: string;
  toHm: string;
  /** Dates locales du club couvertes par les blocages, croissantes. */
  days: string[];
  /** Les jours couverts ne sont plus ceux de l'épreuve : ses horaires ont bougé depuis la pose. */
  stale: boolean;
  blocks: Array<{ id: string; resourceId: string; startTime: string; endTime: string }>;
}

interface HostRow {
  id: string;
  name: string;
  clubSportId: string | null;
  startTime: Date;
  endTime: Date | null;
}


/**
 * Terrains bloqués par un tournoi ou une animation. **Point de passage UNIQUE** de « pose /
 * libère / liste » : c'est le seul module qui écrit une `Reservation` portant `tournamentId` ou
 * `eventId`. Un blocage est une réservation ordinaire — CONFIRMED, du type de l'épreuve, sans
 * joueur, à 0 € — donc visible au planning et invendable sur la grille Réserver.
 */
export class CourtBlockService {
  // ⚠️ Construction PARESSEUSE, jamais un champ initialisé en ligne : ce service porte un
  // singleton exporté (`courtBlockService`, ci-dessous), donc construit au CHARGEMENT DU
  // MODULE — avant même que les mocks locaux d'un fichier de test aient fini de s'initialiser
  // (TDZ). Instancier `SlotAlertService` seulement au premier usage réel évite le crash.
  private _slotAlerts: SlotAlertService | null = null;
  private get slotAlerts(): SlotAlertService {
    if (!this._slotAlerts) this._slotAlerts = new SlotAlertService();
    return this._slotAlerts;
  }
  private _reservations: ReservationService | null = null;
  private get reservations(): ReservationService {
    if (!this._reservations) this._reservations = new ReservationService();
    return this._reservations;
  }

  /** Le type de réservation d'un blocage suit la nature de l'épreuve. */
  private typeOf(host: BlockHost): ReservationType {
    return host.kind === 'tournament' ? 'TOURNAMENT' : 'EVENT';
  }

  /** `where` de LA clé de liaison — jamais reconstruit à la main ailleurs. */
  private hostWhere(host: BlockHost): { tournamentId: string } | { eventId: string } {
    return host.kind === 'tournament' ? { tournamentId: host.id } : { eventId: host.id };
  }

  private async loadClubTz(clubId: string): Promise<string> {
    const club = await prisma.club.findUnique({ where: { id: clubId }, select: { timezone: true } });
    if (!club) throw new Error('CLUB_MISMATCH');
    return club.timezone;
  }

  private async loadHost(clubId: string, host: BlockHost): Promise<HostRow> {
    if (host.kind === 'tournament') {
      const t = await prisma.tournament.findFirst({
        where: { id: host.id, clubId },
        select: { id: true, name: true, clubSportId: true, startTime: true, endTime: true },
      });
      if (!t) throw new Error('TOURNAMENT_NOT_FOUND');
      return t;
    }
    const e = await prisma.clubEvent.findFirst({
      where: { id: host.id, clubId },
      select: { id: true, name: true, clubSportId: true, startTime: true, endTime: true },
    });
    if (!e) throw new Error('EVENT_NOT_FOUND');
    return e;
  }

  private async loadEventSeries(clubId: string, eventSeriesId: string) {
    const series = await prisma.clubEventSeries.findFirst({
      where: { id: eventSeriesId, clubId },
      select: {
        id: true, name: true, clubSportId: true, weekday: true, startLocal: true,
        startDate: true, endDate: true, excludedDates: true, cancelledAt: true,
      },
    });
    if (!series) throw new Error('SERIES_NOT_FOUND');
    if (series.cancelledAt) throw new Error('SERIES_CANCELLED');
    return series;
  }

  /**
   * Apparie une semaine à son occurrence d'animation, par DATE LOCALE (pas par instant : le
   * blocage et l'animation n'ont pas forcément la même heure de début). C'est cet appariement
   * qui permet à l'annulation d'UNE occurrence de libérer SES blocages sans code neuf sur ce
   * chemin — `updateEvent` appelle déjà `releaseCourtBlocks({kind:'event', id: eventId})`.
   */
  private buildEventResolver(occurrences: Array<{ id: string; startTime: Date }>, tz: string) {
    const byDate = new Map(occurrences.map((o) => [DateTime.fromJSDate(o.startTime, { zone: tz }).toISODate(), o.id]));
    return (occurrenceStartUtc: Date): string | null =>
      byDate.get(DateTime.fromJSDate(occurrenceStartUtc, { zone: tz }).toISODate()!) ?? null;
  }

  /**
   * Vérifie que chaque terrain demandé est un terrain ACTIF de ce club — et, quand l'épreuve
   * porte un sport, de CE sport. Une animation sans sport peut bloquer n'importe quel terrain.
   */
  private async assertResources(clubId: string, host: HostRow, resourceIds: string[]): Promise<void> {
    if (resourceIds.length === 0) return;
    const found = await prisma.resource.findMany({
      where: {
        id: { in: resourceIds }, clubId, isActive: true,
        ...(host.clubSportId ? { clubSportId: host.clubSportId } : {}),
      },
      select: { id: true },
    });
    if (found.length !== new Set(resourceIds).size) throw new Error('RESOURCE_NOT_FOUND');
  }

  private publish(clubId: string, resourceId: string, event: SSEEvent): void {
    const sse = SSEService.getInstance();
    sse.broadcast(resourceId, event);
    sse.broadcastClub(clubId, event);
  }

  /**
   * Pose les blocages demandés. **Idempotent** : libère d'abord ceux de l'épreuve, puis pose.
   * C'est le seul chemin — création, modification, redéplacement.
   *
   * ⚠️ On n'annonce aux alertes « un créneau se libère » que ce qui reste RÉELLEMENT libre :
   * sur un redéplacement, la plupart des intervalles libérés sont reposés dans la seconde, et
   * les annoncer enverrait une salve pour des créneaux qui n'ont jamais été en vente.
   */
  async setCourtBlocks(
    clubId: string,
    host: BlockHost,
    input: { resourceIds: string[]; fromHm: string; toHm: string },
  ): Promise<CourtBlockResult> {
    const tz = await this.loadClubTz(clubId);
    const hostRow = await this.loadHost(clubId, host);
    if (!hostRow.endTime) throw new Error('END_TIME_REQUIRED');
    await this.assertResources(clubId, hostRow, input.resourceIds);

    const windows = blockWindows({
      resourceIds: input.resourceIds,
      startTime: hostRow.startTime,
      endTime: hostRow.endTime,
      fromHm: input.fromHm,
      toHm: input.toHm,
      tz,
    });

    const type = this.typeOf(host);
    const link = host.kind === 'tournament'
      ? { tournamentId: host.id, eventId: null }
      : { tournamentId: null, eventId: host.id };

    const { released, created, conflicts } = await serializableTx(async (tx) => {
      // 1. Les blocages actuels de l'épreuve, puis leur annulation — AVANT tout comptage de
      //    conflit, sinon un redéplacement sur les mêmes créneaux se heurterait à lui-même.
      const released = await tx.reservation.findMany({
        where: { ...this.hostWhere(host), status: { not: 'CANCELLED' } },
        select: { id: true, resourceId: true, startTime: true, endTime: true },
      });
      if (released.length) {
        await tx.reservation.updateMany({
          where: { ...this.hostWhere(host), status: { not: 'CANCELLED' } },
          data: { status: 'CANCELLED', cancelledAt: new Date() },
        });
      }

      const created: Array<{ id: string; resourceId: string; startTime: Date; endTime: Date }> = [];
      const conflicts: CourtBlockConflict[] = [];
      if (windows.length === 0) return { released, created, conflicts };

      // 2. UNE seule lecture des occupants sur toute l'étendue demandée : un `count` par
      //    intervalle, c'est 12 requêtes là où une suffit — et il nous faut les détails.
      const minStart = windows.reduce((a, w) => (w.startUtc < a ? w.startUtc : a), windows[0].startUtc);
      const maxEnd = windows.reduce((a, w) => (w.endUtc > a ? w.endUtc : a), windows[0].endUtc);
      const busy = await tx.reservation.findMany({
        where: occupantWhere(input.resourceIds, minStart, maxEnd),
        select: OCCUPANT_SELECT,
      });

      // 3. Pose ce qui est libre, rend ce qui est pris.
      for (const w of windows) {
        const clash = findOccupant(busy, w.resourceId, w.startUtc, w.endUtc);
        if (clash) { conflicts.push(toSlotConflict(clash)); continue; }
        const row = await tx.reservation.create({
          data: {
            resourceId: w.resourceId,
            userId: null,
            startTime: w.startUtc,
            endTime: w.endUtc,
            status: 'CONFIRMED',
            type,
            visibility: 'PRIVATE',
            title: hostRow.name,
            totalPrice: new Prisma.Decimal(0),
            ...link,
          },
          select: { id: true, resourceId: true, startTime: true, endTime: true },
        });
        created.push(row);
      }
      return { released, created, conflicts };
    }, { timeout: 20_000 });

    // Effets de bord APRÈS commit (jamais dans la transaction).
    invalidateClubAvailability(clubId);
    for (const r of released) {
      this.publish(clubId, r.resourceId, {
        type: 'slot_released', resourceId: r.resourceId, reservationId: r.id,
        startTime: r.startTime.toISOString(), endTime: r.endTime.toISOString(),
      });
    }
    for (const b of created) {
      this.publish(clubId, b.resourceId, {
        type: 'slot_confirmed', resourceId: b.resourceId, reservationId: b.id,
        startTime: b.startTime.toISOString(), endTime: b.endTime.toISOString(),
      });
    }

    // ⚠️ Seuls les créneaux qui restent libres après la repose sont annoncés.
    const keptBusy = new Set(created.map((b) => `${b.resourceId}|${b.startTime.toISOString()}`));
    const reallyFreed = released.filter((r) => !keptBusy.has(`${r.resourceId}|${r.startTime.toISOString()}`));
    if (reallyFreed.length) await this.announceFreed(clubId, reallyFreed);

    return {
      created: created.length,
      requested: windows.length,
      blocks: created.map((b) => ({
        id: b.id, resourceId: b.resourceId,
        startTime: b.startTime.toISOString(), endTime: b.endTime.toISOString(),
      })),
      conflicts,
    };
  }

  /**
   * Rend tous les terrains d'une épreuve. Appelée par les QUATRE points de disparition d'une
   * épreuve (annulation et suppression, tournoi et event).
   *
   * ⚠️ Chemin DÉDIÉ, jamais `performCancel` : celui-là est pensé pour la réservation d'un joueur
   * (verrou de tenue de place, exclusion du titulaire des alertes) et `autoRefundOnCancel` n'a
   * rien à rembourser sur un blocage à 0 € sans joueur.
   *
   * ⚠️ Tolérante au club disparu : elle est appelée sur des chemins de suppression, où l'ordre
   * des cascades ne doit pas pouvoir faire échouer la suppression elle-même.
   */
  async releaseCourtBlocks(clubId: string, host: BlockHost): Promise<{ released: number }> {
    const club = await prisma.club.findUnique({ where: { id: clubId }, select: { id: true } });
    if (!club) return { released: 0 };

    const rows = await prisma.reservation.findMany({
      where: { ...this.hostWhere(host), status: { not: 'CANCELLED' } },
      select: { id: true, resourceId: true, startTime: true, endTime: true },
    });
    if (rows.length === 0) return { released: 0 };

    await prisma.reservation.updateMany({
      where: { ...this.hostWhere(host), status: { not: 'CANCELLED' } },
      data: { status: 'CANCELLED', cancelledAt: new Date() },
    });

    invalidateClubAvailability(clubId);
    for (const r of rows) {
      this.publish(clubId, r.resourceId, {
        type: 'slot_released', resourceId: r.resourceId, reservationId: r.id,
        startTime: r.startTime.toISOString(), endTime: r.endTime.toISOString(),
      });
    }
    await this.announceFreed(clubId, rows);

    return { released: rows.length };
  }

  /**
   * Ce que l'écran doit afficher. Tout est DÉRIVÉ des blocages : aucune colonne de configuration,
   * donc aucun risque qu'une valeur stockée mente sur la réalité des réservations.
   */
  async listCourtBlocks(clubId: string, host: BlockHost): Promise<CourtBlockView> {
    const tz = await this.loadClubTz(clubId);
    const hostRow = await this.loadHost(clubId, host);

    const rows = await prisma.reservation.findMany({
      where: { ...this.hostWhere(host), status: { not: 'CANCELLED' } },
      orderBy: [{ startTime: 'asc' }, { id: 'asc' }],
      select: { id: true, resourceId: true, startTime: true, endTime: true },
    });

    const fallback = defaultWindow(hostRow.startTime, hostRow.endTime, tz);
    if (rows.length === 0) {
      return { resourceIds: [], fromHm: fallback.fromHm, toHm: fallback.toHm, days: [], stale: false, blocks: [] };
    }

    const first = rows[0];
    const start = DateTime.fromJSDate(first.startTime, { zone: tz });
    const end = DateTime.fromJSDate(first.endTime, { zone: tz });
    // « 24:00 » se relit comme tel : minuit du lendemain n'est pas une heure de FIN valide en HH:mm.
    const toHm = end.toISODate() !== start.toISODate() && end.hour === 0 && end.minute === 0
      ? '24:00' : end.toFormat('HH:mm');

    const days = [...new Set(rows.map((r) => DateTime.fromJSDate(r.startTime, { zone: tz }).toISODate()!))].sort();
    const resourceIds = [...new Set(rows.map((r) => r.resourceId))];

    // stale : les jours couverts ne sont plus ceux de l'épreuve (horaires modifiés depuis la pose,
    // ou heure de fin effacée — on ne sait alors même plus combien de jours il faudrait couvrir).
    let stale = true;
    if (hostRow.endTime) {
      try {
        const expected = hostDays(hostRow.startTime, hostRow.endTime, tz);
        stale = expected.length !== days.length || expected.some((d, i) => d !== days[i]);
      } catch { stale = true; }
    }

    return {
      resourceIds,
      fromHm: start.toFormat('HH:mm'),
      toHm,
      days,
      stale,
      blocks: rows.map((r) => ({
        id: r.id, resourceId: r.resourceId,
        startTime: r.startTime.toISOString(), endTime: r.endTime.toISOString(),
      })),
    };
  }

  /**
   * « Libérer ces créneaux » : annule les réservations que l'écran a NOMMÉES, puis repose les
   * blocages et rend l'état final.
   *
   * ⚠️ La liste vient de l'écran, jamais « annule tout ce qui gêne » : le club a lu des noms et
   * des montants avant de cliquer, et une réservation apparue entre-temps ne doit pas partir
   * dans le lot. Chaque id est donc revérifié — même club, et chevauchant réellement un créneau
   * de l'épreuve.
   *
   * ⚠️ Une tenue de place PENDING est IGNORÉE : il n'y a rien à rembourser, elle expire seule en
   * dix minutes, et l'écran ne l'offre pas. Elle ressortira comme conflit restant si elle est
   * encore là au moment de la repose — ce qui est exactement l'information juste.
   */
  async freeConflicts(
    clubId: string,
    host: BlockHost,
    reservationIds: string[],
    input: { resourceIds: string[]; fromHm: string; toHm: string },
  ): Promise<CourtBlockResult> {
    if (reservationIds.length > 0) {
      const tz = await this.loadClubTz(clubId);
      const hostRow = await this.loadHost(clubId, host);
      if (!hostRow.endTime) throw new Error('END_TIME_REQUIRED');

      const windows = blockWindows({
        resourceIds: input.resourceIds,
        startTime: hostRow.startTime,
        endTime: hostRow.endTime,
        fromHm: input.fromHm,
        toHm: input.toHm,
        tz,
      });

      const rows = await prisma.reservation.findMany({
        where: { id: { in: reservationIds }, resource: { clubId } },
        select: { id: true, resourceId: true, status: true, startTime: true, endTime: true },
      });
      if (rows.length !== new Set(reservationIds).size) throw new Error('RESERVATION_NOT_FOUND');

      for (const r of rows) {
        const inWindow = windows.some((w) => w.resourceId === r.resourceId
          && r.startTime < w.endUtc && r.endTime > w.startUtc);
        if (!inWindow) throw new Error('RESERVATION_NOT_IN_WINDOW');
      }

      // Annulations HORS transaction : chacune fait ses propres écritures, son remboursement
      // Stripe et ses notifications (`adminCancelReservation` est le chemin mutualisé).
      for (const r of rows) {
        if (r.status !== 'CONFIRMED') continue; // tenue de place : on n'y touche pas
        await this.reservations.adminCancelReservation(r.id, clubId, { alwaysRefund: true });
      }
    }

    return this.setCourtBlocks(clubId, host, input);
  }

  /**
   * Pose une série de blocage PAR TERRAIN coché, reliée à l'animation récurrente. ⚠️ Une
   * transaction PAR TERRAIN (spec §8) : N appels distincts à `adminCreateSeries`, jamais
   * fusionnés dans une seule transaction Serializable de 20 s. Les conflits de chaque terrain
   * sont indépendants et n'arrêtent pas les autres — remontés tels quels, aucune UI de
   * résolution ici (contrairement au lot 1) : la spec les traite comme le `skipped` déjà rendu
   * par `adminCreateSeries`.
   */
  async setSeriesCourtBlocks(
    clubId: string,
    eventSeriesId: string,
    input: { resourceIds: string[]; fromHm: string; toHm: string },
  ): Promise<CourtBlockSeriesResult> {
    const tz = await this.loadClubTz(clubId);
    const series = await this.loadEventSeries(clubId, eventSeriesId);
    await this.assertResources(clubId, {
      id: eventSeriesId, name: series.name, clubSportId: series.clubSportId,
      startTime: series.startDate, endTime: series.endDate,
    }, input.resourceIds);

    if (input.resourceIds.length === 0) return { createdSeries: [] };

    const occurrences = await prisma.clubEvent.findMany({
      where: { seriesId: eventSeriesId }, select: { id: true, startTime: true },
    });
    const resolveEventId = this.buildEventResolver(occurrences, tz);

    const durationMin = durationBetween(input.fromHm, input.toHm);
    const startDate = series.startDate.toISOString().slice(0, 10);
    const endDate = series.endDate.toISOString().slice(0, 10);
    const excludedPeriods = (series.excludedDates as unknown as Array<{ start: string; end: string }>) ?? [];

    const createdSeries: CourtBlockSeriesResult['createdSeries'] = [];
    for (const resourceId of input.resourceIds) {
      const res = await this.reservations.adminCreateSeries({
        clubId, resourceId, type: 'EVENT', title: series.name,
        weekday: series.weekday, startLocal: input.fromHm, durationMin,
        startDate, endDate, excludedPeriods,
        eventSeriesId, resolveEventId,
      });
      createdSeries.push({ resourceId, seriesId: res.seriesId, created: res.created, skipped: res.skipped });
    }
    return { createdSeries };
  }

  /**
   * Prolonge chaque série de blocage liée à l'animation. Charge les occurrences (déjà
   * prolongées côté animation par l'appelant — `EventService.adminExtendSeries` — AVANT cet
   * appel) pour apparier les NOUVELLES semaines à leur `eventId`.
   */
  async extendSeriesCourtBlocks(
    clubId: string,
    eventSeriesId: string,
    newEndDate: string,
  ): Promise<{ extended: Array<{ seriesId: string; created: number; skipped: Array<{ start: string; reason: string }> }> }> {
    const linked = await prisma.reservationSeries.findMany({ where: { eventSeriesId }, select: { id: true } });
    if (linked.length === 0) return { extended: [] };

    const tz = await this.loadClubTz(clubId);
    const occurrences = await prisma.clubEvent.findMany({
      where: { seriesId: eventSeriesId }, select: { id: true, startTime: true },
    });
    const resolveEventId = this.buildEventResolver(occurrences, tz);

    const extended: Array<{ seriesId: string; created: number; skipped: Array<{ start: string; reason: string }> }> = [];
    for (const s of linked) {
      const res = await this.reservations.adminExtendSeries(s.id, clubId, newEndDate, resolveEventId);
      extended.push({ seriesId: s.id, created: res.created, skipped: res.skipped });
    }
    return { extended };
  }

  /**
   * Clôt chaque série de blocage liée. ⚠️ N'annule quasiment rien elle-même : quand l'appelant
   * (`EventService.adminCancelSeries`) a déjà annulé chaque occurrence d'animation future via
   * `updateEvent(...,{status:'CANCELLED'})`, les réservations de blocage de LA MÊME semaine sont
   * déjà libérées (`releaseCourtBlocks` par `eventId`, câblage du lot 1). Ce qui reste à faire
   * ici, et que ce chemin-là ne fait pas, c'est poser `ReservationSeries.cancelledAt` — d'où
   * l'appel à `adminCancelSeries`, qui le fait, et ne retrouve `future: []` que par
   * construction (idempotent, jamais une double notification en pratique).
   */
  async cancelSeriesCourtBlocks(clubId: string, eventSeriesId: string): Promise<{ cancelledSeries: number }> {
    const linked = await prisma.reservationSeries.findMany({ where: { eventSeriesId }, select: { id: true } });
    for (const s of linked) {
      await this.reservations.adminCancelSeries(s.id, clubId);
    }
    return { cancelledSeries: linked.length };
  }

  /**
   * Propage la MÊME période d'exclusion à chaque série de blocage liée — même raisonnement que
   * `cancelSeriesCourtBlocks` : les occurrences déjà générées dans la fenêtre sont déjà libérées
   * par l'appelant via `eventId` ; cet appel enregistre la période sur `ReservationSeries.excludedDates`
   * (pour qu'un futur `extendSeriesCourtBlocks` ne la régénère pas).
   */
  async excludeSeriesCourtBlocksPeriod(
    clubId: string,
    eventSeriesId: string,
    period: { start: string; end: string },
  ): Promise<void> {
    const linked = await prisma.reservationSeries.findMany({ where: { eventSeriesId }, select: { id: true } });
    for (const s of linked) {
      await this.reservations.adminAddExclusionPeriod(s.id, clubId, period);
    }
  }

  /**
   * ⚠️ La LISTE d'un coup, jamais un appel par créneau : annuler un tournoi de deux jours en
   * libère douze, ça doit rester UN message par destinataire. Best-effort : une alerte muette
   * ne doit jamais faire échouer la pose ou la libération.
   */
  private async announceFreed(
    clubId: string,
    rows: Array<{ resourceId: string; startTime: Date; endTime: Date }>,
  ): Promise<void> {
    try {
      await this.slotAlerts.notifyFreedSlots(
        clubId,
        rows.map((r) => ({ resourceId: r.resourceId, startTime: r.startTime, endTime: r.endTime })),
      );
    } catch (e) { reportError(e, { source: 'courtBlocks:notifyFreedSlots' }); }
  }
}

export const courtBlockService = new CourtBlockService();
