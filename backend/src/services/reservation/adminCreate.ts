// ReservationService, maillon « adminCreate » (découpage du 2026-10-13). Les méthodes sont recopiées
// telles quelles depuis l'ancien `reservation.service.ts` ; la classe publique reste
// `ReservationService`, qui hérite de toute la chaîne. Une méthode nouvelle va dans le maillon
// de son sujet (un maillon ne peut appeler que lui-même et ceux qui le précèdent).
import { Prisma } from '@prisma/client';
import { DateTime } from 'luxon';
import { accessControl } from '../access/accessControl.service';
import { prisma } from '../../db/prisma';
import { defaultPlayFormat, assertPlayFormat } from '../../utils/courtType';
import { notifyReservationMemberAssigned, notifyReservationRescheduled } from '../../email/notifications';
import { OCCUPANT_SELECT, occupantWhere, toSlotConflict, findOccupant, type SlotConflict } from './slotOccupants';
import { serializableTx } from '../../db/serializable';
import { isGuestEmail } from '../../utils/guests';
import { HOLD_EXPIRY_MS, AdminCreateReservationParams } from './reservationShared';
import { ReservationOwnPlayers } from './ownPlayers';

export class ReservationAdminCreate extends ReservationOwnPlayers {
  /**
   * Création par un gestionnaire depuis le planning : réservation CONFIRMED qui bloque
   * le créneau. Type libre (Terrain/Coaching/Tournoi/Événement), membre optionnel
   * (sinon userId = null), intitulé optionnel. Non soumise aux limites joueur.
   * Le membre rattaché n'a pas besoin d'être ACTIVE : l'admin peut réserver pour
   * n'importe quel membre du club (override volontaire, contrairement au flux joueur).
   */
  /**
   * Crée le MÊME créneau sur un ou plusieurs terrains, et rend un seul compte rendu.
   *
   * ⚠️ **Une transaction par terrain, un seul compte rendu.** Le succès partiel est RENDU
   * (`created` / `skipped`), jamais silencieux : un tournoi sur 6 terrains dont 2 sont déjà
   * vendus doit poser les 4 autres ET nommer les 2 qui manquent.
   *
   * ⚠️ **La lecture des occupants est UNE requête** pour tous les terrains (`occupantWhere`),
   * jamais un `count` par terrain — c'est ce qui rend le geste tenable, et c'est déjà ce que
   * fait la pose des blocages d'une épreuve.
   *
   * ⚠️ **Plus d'un terrain ⇒ ni titulaire, ni joueurs.** Poser quatre joueurs sur six terrains
   * n'a aucun sens ; le prix et « offert », eux, s'appliquent à chaque terrain. C'est un refus
   * franc (`VALIDATION_ERROR`), pas un arbitrage en silence.
   *
   * ⚠️ Le compte rendu de conflit est la forme PARTAGÉE (`SlotConflict`) : c'est le même écran
   * qui l'affiche que pour les terrains bloqués par une épreuve.
   */
  async adminCreateReservations(params: Omit<AdminCreateReservationParams, 'resourceId'> & {
    resourceIds: string[];
  }): Promise<{ created: Awaited<ReturnType<ReservationAdminCreate['adminCreateReservation']>>[]; skipped: SlotConflict[] }> {
    const { clubId, resourceIds, date, startTime, endTime } = params;
    // Dédoublonné, ordre d'arrivée conservé : le compte rendu suit l'ordre des puces cochées.
    const ids = Array.from(new Set(resourceIds.filter(Boolean)));
    if (ids.length === 0) throw new Error('VALIDATION_ERROR');

    if (ids.length > 1 && (params.memberUserId || (params.playerUserIds ?? []).length > 0)) {
      throw new Error('MULTI_COURT_NO_PLAYERS');
    }
    // Corollaire : ouvrir les places exige un titulaire, et le multi-terrains n'en accepte pas.
    // Refusé AVANT la boucle, pour ne pas poser le premier terrain puis échouer sur le second.
    if (params.openMatch && !params.memberUserId) throw new Error('OPEN_MATCH_NEEDS_HOLDER');

    const resources = await prisma.resource.findMany({
      where: { id: { in: ids } },
      select: { id: true, clubId: true, club: { select: { timezone: true } } },
    });
    // ⚠️ On vérifie que CHAQUE terrain demandé est là, par identité — jamais en comparant des
    // longueurs : un terrain inconnu doit faire échouer TOUT le geste, avant la moindre
    // écriture, plutôt que d'en poser la moitié.
    const byId = new Map(resources.map((r) => [r.id, r]));
    if (ids.some((id) => !byId.has(id))) throw new Error('RESOURCE_NOT_FOUND');
    if (ids.some((id) => byId.get(id)!.clubId !== clubId)) throw new Error('CLUB_MISMATCH');

    const tz = byId.get(ids[0])!.club.timezone;
    const start = DateTime.fromISO(`${date}T${startTime}`, { zone: tz });
    const end = DateTime.fromISO(`${date}T${endTime}`, { zone: tz });
    if (!start.isValid || !end.isValid || end <= start) throw new Error('VALIDATION_ERROR');
    const startUtc = start.toUTC().toJSDate();
    const endUtc = end.toUTC().toJSDate();

    const busy = await prisma.reservation.findMany({
      where: occupantWhere(ids, startUtc, endUtc),
      select: OCCUPANT_SELECT,
    });

    const created: Awaited<ReturnType<ReservationAdminCreate['adminCreateReservation']>>[] = [];
    const skipped: SlotConflict[] = [];
    for (const resourceId of ids) {
      const clash = findOccupant(busy, resourceId, startUtc, endUtc);
      if (clash) { skipped.push(toSlotConflict(clash)); continue; }
      try {
        created.push(await this.adminCreateReservation({ ...params, resourceId }));
      } catch (e) {
        // Une course : quelqu'un a pris le terrain entre notre lecture et notre transaction.
        // On relit l'occupant pour le NOMMER — un « sauté, on ne sait pas pourquoi » n'apprend
        // rien au comptoir, qui a le joueur en face de lui.
        if ((e as Error).message !== 'SLOT_NOT_AVAILABLE') throw e;
        const late = await prisma.reservation.findMany({
          where: occupantWhere([resourceId], startUtc, endUtc), select: OCCUPANT_SELECT, take: 1,
        });
        const row = findOccupant(late, resourceId, startUtc, endUtc);
        if (row) skipped.push(toSlotConflict(row));
      }
    }
    return { created, skipped };
  }

  async adminCreateReservation(params: AdminCreateReservationParams) {
    const { clubId, resourceId, date, startTime, endTime, type, title, memberUserId, price } = params;

    const resource = await prisma.resource.findUnique({
      where: { id: resourceId },
      select: {
        clubId: true, attributes: true,
        clubSport: { select: { sport: { select: { key: true } } } },
        club: { select: { timezone: true } },
      },
    });
    if (!resource)                  throw new Error('RESOURCE_NOT_FOUND');
    if (resource.clubId !== clubId) throw new Error('CLUB_MISMATCH');
    // Simple ou double : même validation que le tunnel joueur ; un choix sur un cours, un
    // tournoi ou un événement n'a pas de sens (VALIDATION_ERROR). Défaut = celui du sport.
    const sportKeyForFormat = resource.clubSport?.sport?.key;
    const courtFormat = (resource.attributes as { format?: string } | null)?.format;
    if (params.playFormat !== undefined && type !== 'COURT') throw new Error('VALIDATION_ERROR');
    const playFormat = type !== 'COURT' ? null
      : params.playFormat !== undefined ? assertPlayFormat(params.playFormat, sportKeyForFormat, courtFormat)
      : defaultPlayFormat(sportKeyForFormat);

    const tz = resource.club.timezone;
    const start = DateTime.fromISO(`${date}T${startTime}`, { zone: tz });
    const end   = DateTime.fromISO(`${date}T${endTime}`, { zone: tz });
    if (!start.isValid || !end.isValid || end <= start) throw new Error('VALIDATION_ERROR');
    if (price !== undefined && (Number.isNaN(price) || price < 0)) throw new Error('VALIDATION_ERROR');
    // « Offert » et un prix sont deux réponses à la même question : les deux ensemble est une
    // saisie incohérente, pas un cas à arbitrer en silence.
    if (params.free && price !== undefined)      throw new Error('VALIDATION_ERROR');
    if (params.free && !params.free.reason?.trim()) throw new Error('VALIDATION_ERROR');
    if (params.lessonParams && type !== 'COACHING') throw new Error('VALIDATION_ERROR');
    // ⚠️ Une partie ouverte sans titulaire n'existe pas : personne pour l'organiser, et aucune
    // clé de répartition du prix. On refuse AVANT toute écriture plutôt que de créer puis de
    // rendre compte d'un échec — c'est une saisie incohérente, pas un arbitrage.
    if (params.openMatch && !memberUserId) throw new Error('OPEN_MATCH_NEEDS_HOLDER');
    if (params.lessonParams && params.lessonParams.capacity < 1) throw new Error('VALIDATION_ERROR');

    const startUtc = start.toUTC().toJSDate();
    const endUtc   = end.toUTC().toJSDate();
    // ⚠️ `priceSet` dit que le prix a été DÉCIDÉ : c'est ce qui permet à « offert » de valoir
    // 0 € sans que le repli tarif ne le refacture à la lecture (cf. reservationPricing.ts).
    // Sans drapeau, 0 € signifie « personne n'a rempli le champ » et le tarif revient.
    const priceSet   = params.free != null || price !== undefined;
    const totalPrice = new Prisma.Decimal(params.free ? 0 : (price ?? 0)); // négatif déjà rejeté plus haut
    // Le motif d'un créneau offert vit dans la note interne : c'est là que le staff le lira, et
    // ça évite une colonne de plus pour une phrase.
    const notes = [
      params.free ? `Offert — ${params.free.reason.trim()}` : null,
      params.notes?.trim() || null,
    ].filter(Boolean).join(' · ') || null;

    let userId: string | null = null;
    if (memberUserId) {
      const membership = await prisma.clubMembership.findUnique({
        where: { userId_clubId: { userId: memberUserId, clubId } },
      });
      if (!membership) throw new Error('VALIDATION_ERROR');
      userId = memberUserId;
    }

    const holdExpiryCutoff = new Date(Date.now() - HOLD_EXPIRY_MS);
    const created = await serializableTx(async (tx) => {
      const conflicts = await tx.reservation.count({
        where: {
          resourceId,
          OR: [
            { status: 'CONFIRMED' },
            { status: 'PENDING', createdAt: { gt: holdExpiryCutoff } },
          ],
          startTime: { lt: endUtc },
          endTime:   { gt: startUtc },
        },
      });
      if (conflicts > 0) throw new Error('SLOT_NOT_AVAILABLE');

      const reservation = await tx.reservation.create({
        data: {
          resourceId,
          userId,
          startTime: startUtc,
          endTime: endUtc,
          status: 'CONFIRMED',
          type,
          title: title?.trim() || null,
          totalPrice,
          priceSet,
          notes,
          playFormat,
        },
      });

      if (params.lessonParams) {
        await tx.lesson.create({ data: {
          reservationId: reservation.id,
          clubId,
          coachId: params.lessonParams.coachId,
          capacity: params.lessonParams.capacity,
          lessonKind: params.lessonParams.lessonKind,
          allowSelfEnroll: params.lessonParams.allowSelfEnroll,
          seriesId: null,
        } });
      }

      return reservation;
    }, { timeout: 10_000 });

    // ⚠️ Les joueurs passent par le MÊME point de passage que le comptoir et /parties
    // (`applyAddParticipant`) : capacité, genre, parts et côté déclaré y sont déjà tenus. Un 2ᵉ
    // chemin d'écriture des parts dériverait — c'est la famille de piège des calculs jumeaux.
    // Un joueur refusé est RENDU à l'appelant : la réservation, elle, reste créée.
    const rejectedPlayers: Array<{ userId: string; reason: string }> = [];
    const extra = Array.from(new Set((params.playerUserIds ?? []).filter((id) => id && id !== userId)));
    if (extra.length > 0) {
      const full = await prisma.reservation.findUnique({
        where: { id: created.id },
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
      for (const playerId of extra) {
        try {
          if (full) await this.applyAddParticipant(full, playerId);
        } catch (e) {
          rejectedPlayers.push({ userId: playerId, reason: (e as Error).message });
        }
      }
    }

    // ⚠️ L'ouverture est un 3ᵉ appel, APRÈS les joueurs : le genre se valide sur le roster
    // COMPLET, et les parts se refigent sur lui (`splitSharesCents`, `frozen`). Comme
    // l'encaissement, son échec ne défait JAMAIS la réservation — il est RENDU, jamais tu :
    // un créneau passé, un sport sans parties ouvertes ou un roster incompatible avec le genre
    // sont des refus légitimes que le comptoir doit lire, sur un créneau qui existe bien.
    // ⚠️ On passe l'identité du TITULAIRE : la garde de propriété de setReservationVisibility
    // n'a pas de sens ici (le staff agit pour son compte, la route est déjà club-scopée), mais
    // la garde de GENRE, elle, est exactement ce qu'on vient y chercher.
    let openMatchError: string | null = null;
    if (params.openMatch && userId) {
      try {
        await this.setReservationVisibility(created.id, userId, {
          visibility: 'PUBLIC',
          targetLevelMin: params.openMatch.targetLevelMin ?? null,
          targetLevelMax: params.openMatch.targetLevelMax ?? null,
          matchGender: params.openMatch.matchGender ?? null,
          competitive: params.openMatch.competitive,
        });
      } catch (e) { openMatchError = (e as Error).message; }
    }
    this.publishSlotChange(clubId, resourceId, {
      type: 'slot_confirmed',
      resourceId,
      reservationId: created.id,
      startTime: created.startTime.toISOString(),
      endTime: created.endTime.toISOString(),
    });
    accessControl.changed(created.id, { confirmed: true, silent: params.notify === false });

    // ⚠️ Un avis par joueur, une seule fois chacun — et rien du tout si le club a décoché. La
    // création par le club était MUETTE jusqu'ici, contrairement à une réservation faite par le
    // joueur lui-même (`confirmReservation` → notifyReservationConfirmed).
    if (params.notify !== false) {
      const refused = new Set(rejectedPlayers.map((r) => r.userId));
      const targets = [userId, ...extra].filter((id): id is string => !!id && !refused.has(id));
      if (targets.length > 0) this.safeNotify(() => this.notifyPlayersAdded(created.id, targets));
    }

    // Forme enrichie (dueAmount, participants, resource) comme les méthodes sœurs : la page
    // encaisse sur `dueAmount` et patche la grille avec l'objet renvoyé.
    const enriched = await this.loadClubReservation(created.id, clubId);
    return { ...enriched, rejectedPlayers, openMatchError };
  }

  /**
   * Prévient chaque joueur d'une réservation créée par le club (best-effort, hors transaction).
   * ⚠️ Un INVITÉ est écarté ici : son adresse est de synthèse, le transport la filtrerait de
   * toute façon — autant ne pas le journaliser à chaque création.
   */
  protected async notifyPlayersAdded(reservationId: string, userIds: string[]): Promise<void> {
    const users = await prisma.user.findMany({
      where: { id: { in: userIds } }, select: { id: true, email: true },
    });
    for (const u of users) {
      if (isGuestEmail(u.email)) continue;
      await notifyReservationMemberAssigned(reservationId, u.id);
    }
  }

  /**
   * Déplacement (horaire et/ou terrain) d'une résa par un gestionnaire — mêmes garanties que
   * `adminCreateReservation` (transaction Serializable, conflits CONFIRMED + PENDING < 10 min),
   * la résa elle-même étant exclue du comptage de conflit. Prix/paiements/participants
   * inchangés. SSE `slot_released` sur l'ancien créneau + `slot_confirmed` sur le nouveau ;
   * notification best-effort aux joueurs de la résa.
   */
  async adminRescheduleReservation(params: {
    clubId: string;
    reservationId: string;
    resourceId: string;
    date: string;       // YYYY-MM-DD (heure locale du club)
    startTime: string;  // HH:mm
    endTime: string;    // HH:mm
  }) {
    const { clubId, reservationId, resourceId, date, startTime, endTime } = params;

    const reservation = await prisma.reservation.findUnique({
      where: { id: reservationId },
      select: { id: true, resourceId: true, startTime: true, endTime: true, status: true, userId: true, resource: { select: { clubId: true } } },
    });
    if (!reservation)                            throw new Error('RESERVATION_NOT_FOUND');
    if (reservation.resource.clubId !== clubId)  throw new Error('CLUB_MISMATCH');
    if (reservation.status === 'CANCELLED')      throw new Error('ALREADY_CANCELLED');
    // ⚠️ Une PENDING est le tunnel de paiement d'un joueur, ouvert 10 min au plus. La déplacer
    // échangeait le créneau SOUS SES PIEDS : `confirmReservation` relit la résa, donc il payait
    // un horaire qu'il n'avait jamais choisi. Le verrou Redis restait en prime sur l'ANCIEN
    // intervalle (créneau affiché libre mais `/hold` en SLOT_ALREADY_HELD) et le nouveau n'en
    // avait aucun. Rien à rattraper ici : ce déplacement n'a jamais été légitime, et la tenue
    // de place expire d'elle-même.
    if (reservation.status !== 'CONFIRMED')      throw new Error('RESERVATION_NOT_CONFIRMED');

    const target = await prisma.resource.findUnique({
      where: { id: resourceId },
      select: { clubId: true, club: { select: { timezone: true } } },
    });
    if (!target)                  throw new Error('RESOURCE_NOT_FOUND');
    if (target.clubId !== clubId) throw new Error('CLUB_MISMATCH');

    const tz = target.club.timezone;
    const start = DateTime.fromISO(`${date}T${startTime}`, { zone: tz });
    const end   = DateTime.fromISO(`${date}T${endTime}`,   { zone: tz });
    if (!start.isValid || !end.isValid || end <= start) throw new Error('VALIDATION_ERROR');

    const startUtc = start.toUTC().toJSDate();
    const endUtc   = end.toUTC().toJSDate();
    const holdExpiryCutoff = new Date(Date.now() - HOLD_EXPIRY_MS);

    const updated = await serializableTx(async (tx) => {
      const conflicts = await tx.reservation.count({
        where: {
          id: { not: reservationId },
          resourceId,
          OR: [
            { status: 'CONFIRMED' },
            { status: 'PENDING', createdAt: { gt: holdExpiryCutoff } },
          ],
          startTime: { lt: endUtc },
          endTime:   { gt: startUtc },
        },
      });
      if (conflicts > 0) throw new Error('SLOT_NOT_AVAILABLE');

      return tx.reservation.update({
        where: { id: reservationId },
        data: { resourceId, startTime: startUtc, endTime: endUtc },
      });
    }, { timeout: 10_000 });

    this.publishSlotChange(clubId, reservation.resourceId, {
      type: 'slot_released',
      resourceId: reservation.resourceId,
      reservationId: updated.id,
      startTime: reservation.startTime.toISOString(),
      endTime: reservation.endTime.toISOString(),
    });
    this.publishSlotChange(clubId, resourceId, {
      type: 'slot_confirmed',
      resourceId,
      reservationId: updated.id,
      startTime: updated.startTime.toISOString(),
      endTime: updated.endTime.toISOString(),
    });
    accessControl.changed(updated.id);

    // L'ANCIEN créneau redevient libre : même événement, pour l'alerte, qu'une annulation —
    // donc les MÊMES exclusions. Sans elles, le titulaire qu'on vient de déplacer recevait
    // « un créneau s'est libéré » pour son propre ancien créneau. (Le statut n'est plus testé :
    // seule une CONFIRMED arrive jusqu'ici.)
    this.safeNotify(async () => {
      await this.slotAlerts.notifyFreedSlots(clubId, [{
        resourceId: reservation.resourceId,
        startTime: reservation.startTime,
        endTime: reservation.endTime,
      }], { excludeUserIds: [reservation.userId] });
    });

    this.safeNotify(() => notifyReservationRescheduled(updated.id, {
      startTime: reservation.startTime, endTime: reservation.endTime,
    }));

    return updated;
  }
}
