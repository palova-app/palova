// ReservationService, maillon « ownPlayers » (découpage du 2026-10-13). Les méthodes sont recopiées
// telles quelles depuis l'ancien `reservation.service.ts` ; la classe publique reste
// `ReservationService`, qui hérite de toute la chaîne. Une méthode nouvelle va dans le maillon
// de son sujet (un maillon ne peut appeler que lui-même et ceux qui le précèdent).
import { Prisma, PlayingSide } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { playerCount, capacityOf } from '../../utils/courtType';
import { notifyReservationMemberAssigned } from '../../email/notifications';
import { sportHasLevels, sportHasOpenMatches, sportHasTeams } from '../rating/level';
import { effectiveTeams, applyTeams, assertRosterGender, assertMixedTeams, type OpenMatchGenderValue } from '../match/matchTeams';
import { serializableTx } from '../../db/serializable';
import { splitSharesCents } from '../match/matchShares';
import { soldWholeOf } from './reservationShared';
import { ReservationAdminParticipants } from './adminParticipants';

export class ReservationOwnPlayers extends ReservationAdminParticipants {
  /** Forme JSON du modal « Gérer les joueurs » : capacité + joueurs (id/nom/part/organisateur). */
  protected mapOwnPlayers(r: {
    id: string;
    playFormat: string | null;
    resource: { attributes: Prisma.JsonValue; clubSport: { sport: { key: string } } };
    participants: Array<{ id: string; userId: string; isOrganizer: boolean; share: Prisma.Decimal; team: number | null; slot: number | null; user: { firstName: string; lastName: string; avatarUrl: string | null; pseudo: string | null; playingSide: PlayingSide | null } }>;
  }) {
    const sportKey = r.resource.clubSport.sport.key;
    const capacity = capacityOf(sportKey, r.resource.attributes, r.playFormat);
    // ⚠️ Équipes dérivées pour TOUT sport qui oppose deux camps (`sportHasTeams`), pas
    // seulement pour ceux qui ont des parties ouvertes : sans elles, le miroir client
    // `matchSlots.ts` retombe sur `team ?? 1` et pose les deux joueurs d'un simple DU MÊME CÔTÉ
    // du mini-terrain. `MatchTeams` gère déjà `capacity: 2` (`half = 1`, repères G/D masqués),
    // il n'y a rien à dessiner de plus.
    const teamed = sportHasTeams(sportKey)
      ? effectiveTeams(r.participants, capacity)
      : r.participants.map((p) => ({ ...p, team: null as 1 | 2 | null, slot: null as number | null }));
    return {
      id: r.id,
      sportKey,
      capacity,
      participants: teamed.map((p) => ({
        id: p.id, userId: p.userId, isOrganizer: p.isOrganizer,
        firstName: p.user.firstName, lastName: p.user.lastName, pseudo: p.user.pseudo, avatarUrl: p.user.avatarUrl,
        share: Number(p.share).toFixed(2),
        team: p.team,
        slot: p.slot,
        playingSide: p.user.playingSide ?? null,
      })),
    };
  }

  /** Lecture des joueurs d'une résa, réservée à son organisateur (modal « Gérer les joueurs »). */
  async getOwnReservationPlayers(reservationId: string, userId: string) {
    const r = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: {
        resource: { select: { attributes: true, clubSport: { select: { sport: { select: { key: true, soldWhole: true } } } } } },
        participants: {
          orderBy: { joinedAt: 'asc' },
          select: { id: true, userId: true, isOrganizer: true, share: true, team: true, slot: true, user: { select: { firstName: true, lastName: true, avatarUrl: true, pseudo: true, playingSide: true } } },
        },
      },
    });
    if (!r)                  throw new Error('RESERVATION_NOT_FOUND');
    if (r.userId !== userId) throw new Error('UNAUTHORIZED');
    return this.mapOwnPlayers(r);
  }

  /** Ajout d'un joueur par l'organisateur depuis « Mes réservations » (membre du club, délai respecté). */
  async addOwnReservationParticipant(
    reservationId: string, userId: string, memberUserId: string, target?: { team?: 1 | 2; slot?: number },
  ) {
    const reservation = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: {
        resource: {
          select: {
            clubId: true, attributes: true, price: true, offPeakPrice: true,
            clubSport: { select: { sport: { select: { key: true, soldWhole: true } } } },
            club: { select: { offPeakHours: true, timezone: true, playerChangeCutoffHours: true } },
          },
        },
      },
    });
    if (!reservation)                       throw new Error('RESERVATION_NOT_FOUND');
    if (reservation.userId !== userId)      throw new Error('UNAUTHORIZED');
    if (reservation.status !== 'CONFIRMED') throw new Error('RESERVATION_NOT_ACTIVE');
    this.assertWithinCutoff(reservation.startTime, reservation.resource.club.playerChangeCutoffHours, 'PLAYER_CHANGE_TOO_LATE');

    await this.applyAddParticipant(reservation, memberUserId, target);
    this.safeNotify(() => notifyReservationMemberAssigned(reservationId, memberUserId));
    return this.getOwnReservationPlayers(reservationId, userId);
  }

  /** Retrait d'un joueur par l'organisateur depuis « Mes réservations » (délai respecté). */
  async removeOwnReservationParticipant(reservationId: string, userId: string, participantId: string) {
    const reservation = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: {
        resource: {
          select: { clubId: true, price: true, offPeakPrice: true, attributes: true, clubSport: { select: { sport: { select: { key: true, soldWhole: true } } } }, club: { select: { offPeakHours: true, timezone: true, playerChangeCutoffHours: true } } },
        },
      },
    });
    if (!reservation)                       throw new Error('RESERVATION_NOT_FOUND');
    if (reservation.userId !== userId)      throw new Error('UNAUTHORIZED');
    if (reservation.status !== 'CONFIRMED') throw new Error('RESERVATION_NOT_ACTIVE');
    this.assertWithinCutoff(reservation.startTime, reservation.resource.club.playerChangeCutoffHours, 'PLAYER_CHANGE_TOO_LATE');

    await this.applyRemoveParticipant(reservation, participantId);
    // Une place vient de se libérer : prévenir les alertes horaires correspondantes.
    this.safeNotify(() => this.matchAlerts.matchAndNotify(reservationId).then(() => undefined));
    return this.getOwnReservationPlayers(reservationId, userId);
  }

  /** Réorganise les équipes (+ places G/D) d'une réservation (propriétaire seul). */
  async setReservationTeams(
    reservationId: string,
    userId: string,
    teams: Record<string, number>,
    slots?: Record<string, number>,
  ) {
    const reservation = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: { resource: { select: { attributes: true, clubSport: { select: { sport: { select: { key: true, soldWhole: true } } } } } } },
    });
    if (!reservation)                  throw new Error('RESERVATION_NOT_FOUND');
    if (reservation.userId !== userId) throw new Error('UNAUTHORIZED');
    const maxPlayers = capacityOf(reservation.resource.clubSport?.sport?.key, reservation.resource.attributes, reservation.playFormat);
    await serializableTx(async (tx) => {
      // ⚠️ Mixte : le découpage proposé doit rester à ≤ 1 joueur de chaque sexe par équipe.
      // Ce mini-terrain (Mon agenda, écran de succès) ne contrôlait rien jusqu'au 2026-08-18,
      // là où son jumeau de /parties (`OpenMatchService.setTeams`) refusait déjà le geste :
      // un tap-pour-permuter suffisait à réunir deux hommes dans l'équipe d'une partie mixte.
      if (reservation.matchGender === 'MIXED') {
        const roster = await tx.reservationParticipant.findMany({
          where: { reservationId }, select: { userId: true, user: { select: { sex: true } } },
        });
        assertMixedTeams('MIXED', roster.map((p) => ({ userId: p.userId, sex: p.user?.sex ?? null })), teams);
      }
      await applyTeams(tx, reservationId, teams, maxPlayers, slots);
    });
    return this.getOwnReservationPlayers(reservationId, userId);
  }

  /**
   * « Je change de côté » — un PARTICIPANT déplace sa propre place dans son équipe.
   *
   * ⚠️ L'équipe ne change JAMAIS : changer d'équipe, c'est refaire les paires composées par
   * l'organisateur — ça reste `setReservationTeams` / `OpenMatchService.setTeams`.
   * ⚠️ Deux cas seulement : place libre → déplacement ; place occupée par mon partenaire
   * d'équipe → ÉCHANGE. Une place occupée n'est donc jamais une impasse, et il n'existe pas de
   * `TEAM_SLOT_TAKEN` ici : le slot étant relatif à l'équipe, on ne peut pas viser l'adversaire.
   * ⚠️ Aucun cutoff : `playerChangeCutoffHours` verrouille les JOUEURS, pas les CÔTÉS. Ouvert
   * jusqu'au début du match.
   * ⚠️ Les maps envoyées à `applyTeams` sont construites ICI, depuis l'état relu sous verrou —
   * jamais reçues du client, qui pourrait avoir une vue périmée et raclerait la position des
   * autres au passage.
   */
  async setMyReservationSlot(reservationId: string, userId: string, slot: number) {
    const reservation = await prisma.reservation.findUnique({
      where: { id: reservationId },
      select: {
        id: true, startTime: true,
        resource: { select: { attributes: true, clubSport: { select: { sport: { select: { key: true, soldWhole: true } } } } } },
        participants: { select: { userId: true } },
      },
    });
    if (!reservation) throw new Error('RESERVATION_NOT_FOUND');

    const format = (reservation.resource.attributes as { format?: string } | null)?.format;
    const maxPlayers = playerCount(format);
    const half = Math.max(1, Math.floor(maxPlayers / 2));
    if (reservation.resource.clubSport?.sport?.key !== 'padel' || half < 2) throw new Error('SLOT_NOT_APPLICABLE');
    if (!reservation.participants.some((p) => p.userId === userId)) throw new Error('NOT_A_PARTICIPANT');
    if (!Number.isInteger(slot) || slot < 0 || slot >= half) throw new Error('TEAM_INVALID');
    if (reservation.startTime.getTime() <= Date.now()) throw new Error('MATCH_IN_PAST');

    await serializableTx(async (tx) => {
      const parts = await tx.reservationParticipant.findMany({
        where: { reservationId },
        orderBy: { joinedAt: 'asc' },
        select: { id: true, userId: true, team: true, slot: true },
      });
      const layout = effectiveTeams(parts, maxPlayers);
      const mine = layout.find((p) => p.userId === userId);
      if (!mine) throw new Error('NOT_A_PARTICIPANT');
      if (mine.slot === slot) return; // déjà là : rien à écrire

      const teams: Record<string, number> = {};
      const slots: Record<string, number> = {};
      for (const p of layout) { teams[p.userId] = p.team; slots[p.userId] = p.slot; }

      const occupant = layout.find((p) => p.team === mine.team && p.slot === slot);
      slots[userId] = slot;
      if (occupant) slots[occupant.userId] = mine.slot; // échange avec le partenaire

      await applyTeams(tx, reservationId, teams, maxPlayers, slots);
    }, { timeout: 10_000 });

    return { id: reservationId };
  }

  /**
   * Ouvre/ferme une réservation confirmée en « partie ouverte » (bascule de visibilité,
   * après coup — la contrepartie post-confirmation d'applyHoldSetup). Owner-only. La place
   * étant déjà tenue par une résa CONFIRMED, on ne pose aucun verrou Redis. PUBLIC réservé
   * au padel ; la fourchette de niveau (grille Padel Magazine) ne vaut qu'en padel et est
   * effacée en repassant PRIVATE. Le modèle de répartition dépendant lui aussi de la
   * visibilité (cf. `matchShares.ts`), la bascule recalcule les parts des participants.
   */
  async setReservationVisibility(
    reservationId: string,
    userId: string,
    input: { visibility: 'PRIVATE' | 'PUBLIC'; targetLevelMin?: number | null; targetLevelMax?: number | null; competitive?: boolean; matchGender?: OpenMatchGenderValue | null },
  ) {
    const reservation = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: {
        resource: {
          select: {
            clubSport: { select: { sport: { select: { key: true, soldWhole: true } } } }, attributes: true,
            club: { select: { levelSystemEnabled: true } },
          },
        },
        participants: { select: { id: true, userId: true, isOrganizer: true, team: true, user: { select: { sex: true } } } },
      },
    });
    if (!reservation)                       throw new Error('RESERVATION_NOT_FOUND');
    if (reservation.userId !== userId)      throw new Error('UNAUTHORIZED');
    if (reservation.status !== 'CONFIRMED') throw new Error('RESERVATION_NOT_ACTIVE');
    if (reservation.startTime.getTime() <= Date.now()) throw new Error('RESERVATION_IN_PAST');

    const sportKey = reservation.resource.clubSport.sport.key;
    // ⚠️ `sportHasOpenMatches`, PAS `sportHasLevels` : le tennis ouvre des parties sans entrer
    // dans le Glicko. Code d'erreur historique conservé (les clients le mappent déjà).
    if (input.visibility === 'PUBLIC' && !sportHasOpenMatches(sportKey)) throw new Error('OPEN_MATCH_PADEL_ONLY');

    // Changer le type Amicale/Compétitive après qu'un résultat a été saisi fausserait
    // l'audit : refusé s'il diffère ET qu'un match non annulé existe déjà.
    if (input.competitive !== undefined && input.competitive !== reservation.competitive) {
      const recorded = await prisma.match.findFirst({
        where: { reservationId, status: { not: 'CANCELLED' } },
        select: { id: true },
      });
      if (recorded) throw new Error('MATCH_ALREADY_RECORDED');
    }

    // ⚠️ TROIS drapeaux, pas un. Le genre est un axe INDÉPENDANT du classement (le gater sur
    // `levelSystemEnabled` effacerait le genre des parties d'un club qui a simplement coupé les
    // niveaux) — et depuis le 2026-08-22 « la partie est ouverte » est un axe de plus, le
    // tennis ayant des parties ouvertes sans niveau ni genre.
    // « La partie reste ouverte » est tranché par la garde `sportHasOpenMatches` ci-dessus ;
    // `keepLevel` = la fourchette (padel + réglage du club) ; `keepGender` = Féminine/Mixte
    // (padel seul). C'est ICI que se joue la cause racine des bornes qui survivaient à une
    // désactivation : l'écriture n'était gatée que sur le sport.
    const keepLevel = input.visibility === 'PUBLIC' && sportHasLevels(sportKey) && reservation.resource.club.levelSystemEnabled;
    const keepGender = input.visibility === 'PUBLIC' && sportHasLevels(sportKey);

    // Genre : conservé en PUBLIC + padel, effacé sinon. On valide les participants DÉJÀ
    // présents contre le nouveau genre (GENDER_PARTICIPANTS_CONFLICT si conflit).
    const matchGender: OpenMatchGenderValue | null = keepGender ? (input.matchGender ?? null) : null;
    // ⚠️ On ne valide QUE le changement de genre. Le panneau republie l'état complet à chaque
    // geste (curseur de niveau débouncé, bascule Classée/Amicale…) : revalider un genre
    // INCHANGÉ rendait tout le panneau inutilisable dès qu'un roster avait dérivé — plus moyen
    // de toucher au niveau, ni même de revenir à « Ouverte à tous », puisque chaque appel
    // repartait en erreur. La conformité du roster se garde à l'ENTRÉE des joueurs
    // (`applyAddParticipant`, `setReservationTeams`, join), pas à la republication.
    if (matchGender && matchGender !== reservation.matchGender) {
      const maxPlayers = capacityOf(reservation.resource.clubSport?.sport?.key, reservation.resource.attributes, reservation.playFormat);
      const layout = effectiveTeams(reservation.participants.map((p) => ({ team: p.team, slot: null as number | null, userId: p.userId, user: p.user })), maxPlayers);
      assertRosterGender(matchGender, layout.map((p) => ({ sex: p.user?.sex ?? null, team: p.team, isOrganizer: p.userId === reservation.userId })));
    }

    const priceCents = Math.round(Number(reservation.totalPrice) * 100);
    const capacity = capacityOf(reservation.resource.clubSport?.sport?.key, reservation.resource.attributes, reservation.playFormat);

    // Verrou + écriture dans une transaction Serializable : entre la lecture de départ et cette
    // écriture, un join/leave concurrent (`OpenMatchService.applyShares`, même verrou FOR UPDATE)
    // a pu changer le nombre de participants. Sans le verrou et la relecture fraîche ci-dessous,
    // cette bascule écrirait des parts calculées sur un effectif PÉRIMÉ par-dessus celles,
    // correctes, que le join/leave vient de poser — la somme des parts cesserait de valoir le prix.
    const updated = await serializableTx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM reservations WHERE id = ${reservationId} FOR UPDATE`;

      const row = await tx.reservation.update({
        where: { id: reservationId },
        data: {
          visibility: input.visibility === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE',
          targetLevelMin: keepLevel ? (input.targetLevelMin ?? null) : null,
          targetLevelMax: keepLevel ? (input.targetLevelMax ?? null) : null,
          competitive: input.competitive ?? reservation.competitive,
          matchGender,
        },
        select: { id: true, visibility: true, targetLevelMin: true, targetLevelMax: true, competitive: true, matchGender: true },
      });

      // Depuis le 2026-09-28 les deux visibilités partagent PAR PLACE (cf. `splitShares`) : ce
      // recalcul, sur la liste FRAÎCHE de participants (verrouillée ci-dessus), ne change donc plus
      // rien au modèle — il rattrape seulement des parts écrites avant ce changement.
      const rows = await tx.reservationParticipant.findMany({
        where: { reservationId },
        select: { id: true, isOrganizer: true },
      });
      const shares = splitSharesCents(rows, priceCents, {
        frozen: true,
        capacity,
        whole: soldWholeOf(reservation.resource),
      });
      for (let i = 0; i < rows.length; i++) {
        await tx.reservationParticipant.update({
          where: { id: rows[i].id },
          data: { share: new Prisma.Decimal(shares[i]).div(100) },
        });
      }

      return row;
    }, { timeout: 10_000 });

    // Publication après coup : une partie devient rejoignable → prévenir les alertes horaires.
    if (updated.visibility === 'PUBLIC') {
      this.safeNotify(() => this.matchAlerts.matchAndNotify(reservationId).then(() => undefined));
    }
    return updated;
  }
}
