import { prisma } from '../../db/prisma';
import { reportError } from '../../observability/reportError';
import { Prisma } from '@prisma/client';
import { SetScore, winningTeam, validateMatchSets } from '../rating/score';
import { applyMatchRatings, decayForInactivity, TeamPlayer } from '../rating/match-rating';
import {
  DEFAULT_RD, DEFAULT_VOLATILITY, SKIP_DEFAULT_LEVEL,
  isProvisional, levelToRating, ratingToLevel,
} from '../rating/level';
import { notifyMatchPendingConfirmation, notifyNewMatchComment, notifyMatchReminder, notifyMatchCorrected, notifyLevelChanged, notifyMatchNoAgreement } from '../../email/notifications';
import { recomputeSportRatings } from '../rating/recompute';
import { effectiveTeams } from './matchTeams';
import { RECORD_WINDOW_DAYS } from './matchWindow';
import { finalizesOnConfirm } from './matchConfirmation';
import { correctedDeadline } from './matchDeadline';
import { playerCount } from '../../utils/courtType';
import { serializableTx } from '../../db/serializable';
import { assertRateLimit } from '../infra/rateLimit';
import { sportHasLevels } from '../rating/level';

/**
 * Heures dont dispose un joueur pour confirmer un résultat avant validation d'office.
 *
 * ⚠️ 24 h depuis le 2026-08-12, contre 72 h auparavant. Combinée à
 * « une voix adverse suffit », la validation devient beaucoup plus rapide : un score faux
 * peut devenir définitif en quelques secondes, là où il avait trois relecteurs et trois jours.
 * C'est un arbitrage assumé, pas un effet de bord.
 *
 * ⚠️ EXPORTÉE, et c'est tout son objet : `prospectDemo/populate.ts` portait un
 * `72 * 3600 * 1000` codé en dur. Deux valeurs jumelles qui dérivent, c'est le défaut
 * récurrent de ce projet — et ici le symptôme serait muet : les matchs « à confirmer » du
 * décor de démonstration se valideraient au premier tick du cron, et la carte s'éteindrait
 * toute seule sans que rien ne l'explique.
 */
export const CONFIRM_WINDOW_HOURS = 24;

/**
 * Motif porté par un match clos parce qu'il n'est pas allé à son terme (blessure, pluie,
 * « 2-2 dans la 3ᵉ »). Sert de MARQUEUR, pas seulement de libellé.
 *
 * ⚠️ Sans lui, « match non terminé » n'éteindrait rien : `listToRecord` retient les
 * réservations dont TOUS les matchs sont `CANCELLED` — et c'est délibéré, c'est ce qui permet
 * de ressaisir un score après une annulation par le club. Un match interrompu, lui, n'a rien
 * à ressaisir : la carte « Résultat à saisir » doit disparaître.
 */
export const UNFINISHED_REASON = 'MATCH_NON_TERMINE';

/**
 * Motif porté par un match annulé faute d'accord entre les deux équipes (cf. `autoValidateDue`).
 * Distinct d'`UNFINISHED_REASON` : un match sans accord a été JOUÉ, il n'y a simplement pas de
 * score que les deux camps reconnaissent.
 */
export const NO_AGREEMENT_REASON = 'PAS_D_ACCORD';

/*
 * Désaccord sur un score — les joueurs s'arrangent entre eux, le club n'arbitre plus
 * (décision d'Emil du 2026-09-22).
 *
 * Il n'y a plus de « contestation » : on CONFIRME le score, ou on en PROPOSE un autre
 * (`correctScore`), et c'est à l'autre équipe de répondre. `disputedAt` ne veut plus dire
 * « contesté » mais « les DEUX équipes ont proposé un score » : il est posé la première fois
 * qu'une équipe corrige le score de l'autre, et jamais effacé.
 * À l'échéance (`autoValidateDue`) : sans désaccord, le score est validé ; avec désaccord, le
 * match est ANNULÉ — il ne compte pour personne. Le club garde seulement `voidMatch`.
 */

/**
 * Une réservation sur laquelle un score peut naître : celle qui a été VENDUE et jouée.
 * Point de passage unique des deux saisies (score et « match non terminé »).
 */
function assertPlayableReservation(status: string): void {
  if (status !== 'CONFIRMED') throw new Error('RESERVATION_NOT_CONFIRMED');
}

export interface CreateMatchInput {
  teams: Record<1 | 2, string[]>;
  sets: SetScore[];
  now: Date;
  competitive?: boolean; // pris en compte SEULEMENT pour une résa privée ; PUBLIC hérite de la résa
}

export class MatchService {
  /** Crée un résultat PENDING depuis une réservation COURT à 4 joueurs. L'auteur est confirmé d'office. */
  async createFromReservation(reservationId: string, authorUserId: string, input: CreateMatchInput) {
    const { teams, now } = input;

    const t1 = teams?.[1] ?? [];
    const t2 = teams?.[2] ?? [];
    const all = [...t1, ...t2];
    if (t1.length !== 2 || t2.length !== 2 || new Set(all).size !== 4) throw new Error('VALIDATION_ERROR');
    // Le tableau VALIDÉ remplace celui du client partout en dessous : rien de brut n'atteint
    // `winningTeam`, l'écriture en base ni, plus tard, le moteur Glicko.
    const sets = validateMatchSets(input.sets);

    const reservation = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: {
        participants: { select: { userId: true } },
        resource: { select: { clubId: true, clubSport: { select: { sportId: true, sport: { select: { key: true } } } }, club: { select: { levelSystemEnabled: true } } } },
      },
    });
    if (!reservation) throw new Error('RESERVATION_NOT_FOUND');
    if (reservation.type !== 'COURT') throw new Error('NOT_A_COURT_RESERVATION');
    // ⚠️ Le créneau doit avoir été VENDU : une résa annulée n'a pas été jouée, une PENDING est
    // une tenue de place que personne n'a payée. L'écran ne les propose pas (`listToRecord` ne
    // liste que du CONFIRMED) — l'API, elle, les acceptait, et un match sorti de là compte pour
    // le niveau comme un autre.
    assertPlayableReservation(reservation.status);

    const participantIds = new Set(reservation.participants.map((p) => p.userId));
    if (!participantIds.has(authorUserId)) throw new Error('NOT_A_PARTICIPANT');
    if (participantIds.size !== 4) throw new Error('NEEDS_FOUR_PLAYERS');
    if (!all.every((id) => participantIds.has(id))) throw new Error('VALIDATION_ERROR');
    if (reservation.startTime.getTime() > now.getTime()) throw new Error('MATCH_NOT_PLAYED_YET');
    if (!reservation.resource.club.levelSystemEnabled) throw new Error('LEVEL_SYSTEM_DISABLED');
    // ⚠️ Le club a beau avoir le niveau activé, ce SPORT peut ne pas en avoir (simulateur de
    // golf, tennis…) : l'écran ne propose jamais la saisie, l'API l'acceptait — et un score posé
    // là créait un niveau Glicko pour un sport qui n'en a pas. Même code que le club coupé :
    // déjà mappé côté routes et côté client.
    if (!sportHasLevels(reservation.resource.clubSport?.sport?.key)) throw new Error('LEVEL_SYSTEM_DISABLED');

    // ⚠️ `DISPUTED` (litiges d'avant le 2026-09-22) compte comme un match existant. Seul
    // `CANCELLED` rouvre la saisie — c'est ainsi qu'on ressaisit après une annulation par le
    // club —, SAUF l'annulation faute d'accord : ressaisir rouvrirait le désaccord clos.
    const existing = await prisma.match.findFirst({
      where: {
        reservationId,
        OR: [
          { status: { in: ['PENDING', 'CONFIRMED', 'DISPUTED'] } },
          { status: 'CANCELLED', cancelledReason: NO_AGREEMENT_REASON },
        ],
      },
      select: { id: true },
    });
    if (existing) throw new Error('MATCH_ALREADY_EXISTS');

    const teamOf = (userId: string): number => (t1.includes(userId) ? 1 : 2);
    const confirmDeadline = new Date(now.getTime() + CONFIRM_WINDOW_HOURS * 3600 * 1000);
    // PUBLIC (partie ouverte) → hérite du type déclaré, verrouillé (l'input ne peut pas
    // basculer en amicale à la saisie pour esquiver une défaite). Privé → input, défaut true.
    const competitive = reservation.visibility === 'PUBLIC'
      ? reservation.competitive
      : (input.competitive ?? true);

    const match = await prisma.match.create({
      data: {
        clubId: reservation.resource.clubId,
        sportId: reservation.resource.clubSport.sportId,
        reservationId,
        playedAt: reservation.startTime,
        status: 'PENDING',
        createdByUserId: authorUserId,
        sets: sets as unknown as object,
        winningTeam: winningTeam(sets),
        competitive,
        confirmDeadline,
        players: {
          create: all.map((userId) => ({
            userId,
            team: teamOf(userId),
            confirmation: userId === authorUserId ? 'CONFIRMED' : 'PENDING',
          })),
        },
      },
      include: { players: true },
    });
    this.safeNotify(() => notifyMatchPendingConfirmation(match.id));
    return match;
  }

  /**
   * Réservations padel jouées (< 7 j) où `userId` est PARTICIPANT (pas seulement organisateur),
   * à 4 joueurs, sans résultat non annulé, club à niveau activé, Compétitive (une Amicale ne
   * sollicite jamais — saisie manuelle toujours possible depuis « Mes réservations ») — prêtes
   * à saisir. Le côté/slot d'équipe est résolu à la lecture (effectiveTeams), comme listUserReservations.
   */
  async listToRecord(userId: string, now: Date) {
    const from = new Date(now.getTime() - RECORD_WINDOW_DAYS * 24 * 3600 * 1000);
    const rows = await prisma.reservation.findMany({
      where: {
        type: 'COURT',
        status: 'CONFIRMED',
        competitive: true,
        endTime: { lte: now, gte: from },
        participants: { some: { userId } },
        resource: { club: { levelSystemEnabled: true }, clubSport: { sport: { key: 'padel' } } },
      },
      orderBy: { endTime: 'desc' },
      select: {
        id: true, startTime: true, endTime: true, competitive: true, visibility: true,
        resource: {
          select: {
            name: true, attributes: true,
            clubSport: { select: { sport: { select: { key: true, name: true } } } },
            club: { select: { slug: true, name: true, timezone: true } },
          },
        },
        participants: {
          orderBy: { joinedAt: 'asc' },
          select: { userId: true, isOrganizer: true, team: true, slot: true, user: { select: { firstName: true, lastName: true, avatarUrl: true, pseudo: true } } },
        },
        matches: { select: { status: true, cancelledReason: true } },
      },
    });

    return rows
      // ⚠️ « Tous les matchs CANCELLED » est délibéré : après une annulation par le club, les
      // joueurs doivent pouvoir RESSAISIR. Mais un match déclaré NON TERMINÉ n'a rien à
      // ressaisir — sans cette seconde condition, la carte resterait allumée pour toujours.
      .filter((r) => r.participants.length === 4
        && r.matches.every((m) => m.status === 'CANCELLED')
        && !r.matches.some((m) => m.cancelledReason === UNFINISHED_REASON || m.cancelledReason === NO_AGREEMENT_REASON))
      .map((r) => {
        const capacity = playerCount((r.resource.attributes as { format?: string } | null)?.format);
        const teamed = effectiveTeams(r.participants, capacity);
        return {
          reservationId: r.id,
          startTime: r.startTime,
          endTime: r.endTime,
          competitive: r.competitive,
          visibility: r.visibility,
          club: { slug: r.resource.club.slug, name: r.resource.club.name, timezone: r.resource.club.timezone },
          resourceName: r.resource.name,
          sport: { key: r.resource.clubSport.sport.key, name: r.resource.clubSport.sport.name },
          players: teamed.map((p) => ({
            userId: p.userId, isOrganizer: p.isOrganizer,
            firstName: p.user.firstName, lastName: p.user.lastName, pseudo: p.user.pseudo, avatarUrl: p.user.avatarUrl,
            team: p.team, slot: p.slot,
          })),
        };
      });
  }

  /**
   * Matchs PENDING en attente de MA confirmation (= `needsMyConfirmation` de l'historique
   * complet /api/me/matches), triés par échéance croissante (le plus urgent d'abord). DTO
   * léger, pensé pour l'alerte proactive — pas l'historique complet.
   */
  async listToConfirm(userId: string) {
    const rows = await prisma.matchPlayer.findMany({
      // Niveau désactivé → le club ne sollicite plus (même règle que listToRecord) :
      // la confirmation ne sert qu'au classement, que finalize() n'appliquera pas.
      where: { userId, confirmation: 'PENDING', match: { status: 'PENDING', club: { levelSystemEnabled: true } } },
      orderBy: { match: { confirmDeadline: 'asc' } },
      select: {
        match: {
          select: {
            id: true, playedAt: true, sets: true, competitive: true, confirmDeadline: true, disputedAt: true,
            club: { select: { slug: true, name: true, timezone: true } },
            reservation: { select: { resource: { select: { name: true } } } },
            players: {
              select: {
                userId: true, team: true,
                user: { select: { firstName: true, lastName: true, avatarUrl: true, pseudo: true } },
              },
            },
          },
        },
      },
    });

    return rows.map((r) => ({
      matchId: r.match.id,
      playedAt: r.match.playedAt,
      sets: r.match.sets,
      competitive: r.match.competitive,
      confirmDeadline: r.match.confirmDeadline,
      disputedAt: r.match.disputedAt,
      club: r.match.club,
      resourceName: r.match.reservation?.resource?.name ?? null,
      players: r.match.players.map((p) => ({
        userId: p.userId, team: p.team,
        firstName: p.user.firstName, lastName: p.user.lastName, pseudo: p.user.pseudo, avatarUrl: p.user.avatarUrl,
      })),
    }));
  }

  /** Exécute un envoi d'email en best-effort : un échec est loggé, jamais propagé. */
  private safeNotify(fn: () => Promise<void>): void {
    Promise.resolve(fn()).catch((err) => reportError(err, { source: 'safeNotify:match' }));
  }

  private async loadPending(matchId: string, userId: string) {
    const match = await prisma.match.findUnique({
      where: { id: matchId },
      // `team` : `confirm` a besoin de savoir si celui qui valide est dans le camp ADVERSE
      // de l'auteur du score — c'est ce qui tranche.
      include: { players: { select: { userId: true, team: true, confirmation: true } } },
    });
    if (!match) throw new Error('MATCH_NOT_FOUND');
    if (!match.players.some((p) => p.userId === userId)) throw new Error('NOT_A_MATCH_PLAYER');
    if (match.status !== 'PENDING') throw new Error('MATCH_NOT_PENDING');
    return match;
  }

  /**
   * Le joueur confirme le résultat.
   *
   * Deux chemins de finalisation, et ils sont complémentaires :
   *  - une voix ADVERSE tranche tout de suite (2026-08-12) ;
   *  - sinon, les 4 confirmations suffisent — le partenaire de l'auteur peut être le dernier.
   */
  async confirm(matchId: string, userId: string): Promise<void> {
    const match = await this.loadPending(matchId, userId);
    await prisma.matchPlayer.update({
      where: { matchId_userId: { matchId, userId } },
      data: { confirmation: 'CONFIRMED' },
    });

    // ⚠️ Le partenaire de l'auteur n'est pas contradictoire : il ne peut pas valider un score
    // que son propre camp a saisi. Une ligne incohérente (auteur hors des 4, équipe absente)
    // retombe silencieusement sur le recomptage ci-dessous plutôt que de lever.
    const teamOf = (uid: string) => match.players.find((p) => p.userId === uid)?.team as 1 | 2 | undefined;
    const authorTeam = teamOf(match.createdByUserId);
    const confirmerTeam = teamOf(userId);
    if (authorTeam && confirmerTeam && finalizesOnConfirm(authorTeam, confirmerTeam)) {
      await this.finalize(matchId);
      return;
    }
    // ⚠️ On RECOMPTE en base, APRÈS avoir écrit — décider à partir de l'état lu au début
    // faisait renoncer les DEUX derniers joueurs qui validaient dans la même fenêtre (chacun
    // voyait l'autre encore en attente), et le match restait « en attente » aux yeux des 4
    // jusqu'à l'auto-validation, 72 h plus tard.
    // Si les deux passent quand même ici, `finalize` est idempotent : le second ne fait rien.
    const restants = await prisma.matchPlayer.count({
      where: { matchId, confirmation: { not: 'CONFIRMED' } },
    });
    if (restants === 0) await this.finalize(matchId);
  }

  /**
   * Le match a été interrompu : on le clôt SANS vainqueur.
   *
   * ⚠️ Aucun score n'est stocké — `validateMatchSets` exige 2 ou 3 manches avec un vainqueur
   * strict, et un match interrompu n'en a pas. Les deux mauvaises sorties d'avant : ne rien
   * saisir (et se faire relancer 7 jours), ou laisser tomber la manche inachevée (ce qui
   * donnait la victoire à l'équipe 1 PAR CONVENTION, et comptait pour le niveau).
   * ⚠️ Clos en CANCELLED, jamais laissé en PENDING : `autoValidateDue` ne doit pas avoir à le
   * connaître, et aucun niveau ne bouge.
   * ⚠️ Le marqueur `UNFINISHED_REASON` est indispensable — voir sa documentation.
   */
  async markUnfinished(reservationId: string, userId: string, opts: { now: Date }): Promise<void> {
    const reservation = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: {
        participants: { select: { userId: true } },
        resource: { select: { clubId: true, clubSport: { select: { sportId: true } } } },
      },
    });
    if (!reservation) throw new Error('RESERVATION_NOT_FOUND');
    if (reservation.type !== 'COURT') throw new Error('NOT_A_COURT_RESERVATION');
    assertPlayableReservation(reservation.status); // même garde que la saisie d'un score
    if (!reservation.participants.some((p) => p.userId === userId)) throw new Error('NOT_A_PARTICIPANT');
    if (reservation.startTime.getTime() > opts.now.getTime()) throw new Error('MATCH_NOT_PLAYED_YET');

    const existing = await prisma.match.findFirst({
      where: { reservationId, status: { in: ['PENDING', 'CONFIRMED', 'DISPUTED'] } },
      select: { id: true },
    });
    if (existing) throw new Error('MATCH_ALREADY_EXISTS');

    await prisma.match.create({
      data: {
        clubId: reservation.resource.clubId,
        sportId: reservation.resource.clubSport.sportId,
        reservationId,
        playedAt: reservation.startTime,
        status: 'CANCELLED',
        createdByUserId: userId,
        sets: [] as unknown as Prisma.InputJsonValue,
        winningTeam: null,
        competitive: reservation.competitive,
        confirmDeadline: new Date(opts.now.getTime() + CONFIRM_WINDOW_HOURS * 3600 * 1000),
        cancelledAt: opts.now,
        cancelledByUserId: userId,
        cancelledReason: UNFINISHED_REASON,
        ratingsAppliedAt: null,
      },
    });
  }

  /**
   * Un joueur propose un autre score — c'est la SEULE réponse à un désaccord.
   *
   * ⚠️ N'accepte QUE des manches : ni `teams`, ni `competitive`. Le contournement « je repasse
   * mon match en amicale pour effacer ma défaite » n'est pas REPRÉSENTABLE, pas seulement
   * interdit — c'est la même précaution que `createFromReservation` prend déjà à la saisie
   * d'une partie ouverte.
   * ⚠️ Celui qui propose devient l'AUTEUR du score (`createdByUserId`) : c'est à l'équipe d'en
   * face de le confirmer (`finalizesOnConfirm`). Sans ça, après une contre-proposition, la
   * confirmation de celui qui avait saisi en premier ne trancherait plus rien.
   * ⚠️ Une proposition venue de l'équipe ADVERSE de l'auteur pose `disputedAt` (désaccord) :
   * à l'échéance, le match sera annulé plutôt que validé. Corriger sa propre faute de frappe,
   * au sein du même camp, n'est pas un désaccord.
   * ⚠️ L'échéance reste celle du MATCH (`correctedDeadline` : plancher 12 h, borne 48 h après
   * la première saisie) — c'est la borne qui arrête le ping-pong.
   * ⚠️ Aucun rejeu de niveau à prévoir : un match PENDING n'a jamais été appliqué
   * (`ratingsAppliedAt` n'est posé qu'à `finalize`). C'est ce qui rend ce geste petit.
   */
  async correctScore(matchId: string, userId: string, rawSets: unknown): Promise<void> {
    const sets = validateMatchSets(rawSets);
    // Anti-salve : chaque correction notifie 3 personnes. Fail-open si Redis est muet.
    await assertRateLimit('match:correct', matchId, 5, 3600);

    await serializableTx(async (tx) => {
      const match = await tx.match.findUnique({
        where: { id: matchId },
        select: {
          id: true, status: true, disputedAt: true, createdAt: true, confirmDeadline: true,
          createdByUserId: true,
          players: { select: { userId: true, team: true } },
        },
      });
      if (!match) throw new Error('MATCH_NOT_FOUND');
      if (!match.players.some((p) => p.userId === userId)) throw new Error('NOT_A_MATCH_PLAYER');
      // DISPUTED : litiges ouverts avant le 2026-09-22, que les joueurs peuvent encore régler.
      if (match.status !== 'PENDING' && match.status !== 'DISPUTED') {
        throw new Error('MATCH_ALREADY_SETTLED');
      }

      const teamOf = (uid: string) => match.players.find((p) => p.userId === uid)?.team;
      const authorTeam = teamOf(match.createdByUserId);
      const counterProposal = authorTeam != null && teamOf(userId) !== authorTeam;
      const now = new Date();

      await tx.match.update({
        where: { id: matchId },
        data: {
          status: 'PENDING',
          sets: sets as unknown as Prisma.InputJsonValue,
          winningTeam: winningTeam(sets),
          createdByUserId: userId,
          disputedAt: match.disputedAt ?? (counterProposal ? now : null),
          confirmDeadline: correctedDeadline(match.createdAt, match.confirmDeadline, now),
        },
      });

      // Celui qui corrige est réputé d'accord avec son propre score ; les autres repassent en
      // attente — y compris ceux qui avaient déjà confirmé l'ancien, qui n'ont pas validé
      // celui-ci.
      await tx.matchPlayer.updateMany({
        where: { matchId, userId: { not: userId } },
        data: { confirmation: 'PENDING' },
      });
      await tx.matchPlayer.update({
        where: { matchId_userId: { matchId, userId } },
        data: { confirmation: 'CONFIRMED' },
      });
    });

    await this.traceCorrection(matchId, userId, sets);
    this.safeNotify(() => notifyMatchCorrected(matchId, userId));
  }

  /**
   * Écrit la correction dans le fil du match.
   *
   * ⚠️ Best-effort : une trace qui échoue ne doit pas annuler une correction déjà écrite. Le
   * fil est le seul endroit que les 4 joueurs lisent, et il porte déjà qui et quand.
   */
  private async traceCorrection(matchId: string, userId: string, sets: SetScore[]): Promise<void> {
    try {
      const body = `A corrigé le score : ${sets.map(([a, b]) => `${a}-${b}`).join(' / ')}.`;
      await prisma.matchComment.create({ data: { matchId, userId, body } });
    } catch (e) {
      console.error('[match] trace de correction échouée', (e as Error).message);
    }
  }

  /** Autorise l'accès au fil d'un match : l'un des 4 joueurs, OU un staff du club. Sinon jette. */
  private async assertMatchAccess(matchId: string, userId: string) {
    const match = await prisma.match.findUnique({
      where: { id: matchId },
      select: { id: true, clubId: true, status: true, disputedAt: true, players: { select: { userId: true } } },
    });
    if (!match) throw new Error('MATCH_NOT_FOUND');
    const isPlayer = match.players.some((p) => p.userId === userId);
    if (!isPlayer) {
      const staff = await prisma.clubMember.findUnique({
        where: { userId_clubId: { userId, clubId: match.clubId } },
        select: { role: true },
      });
      if (!staff) throw new Error('FORBIDDEN'); // toute adhésion ClubMember = staff (OWNER/ADMIN/STAFF)
    }
    return match;
  }

  /** Fil de discussion d'un match (lecture). `isStaff` qualifie l'AUTEUR de chaque message. */
  async listComments(matchId: string, userId: string) {
    const match = await this.assertMatchAccess(matchId, userId);
    const [comments, staff] = await Promise.all([
      prisma.matchComment.findMany({
        where: { matchId },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true, userId: true, body: true, createdAt: true,
          user: { select: { firstName: true, lastName: true, avatarUrl: true, pseudo: true } },
        },
      }),
      prisma.clubMember.findMany({ where: { clubId: match.clubId }, select: { userId: true } }),
    ]);
    const staffIds = new Set(staff.map((s) => s.userId));
    return {
      status: match.status,
      comments: comments.map((c) => ({
        id: c.id,
        body: c.body,
        createdAt: c.createdAt,
        isStaff: staffIds.has(c.userId),
        author: { firstName: c.user.firstName, lastName: c.user.lastName, pseudo: c.user.pseudo, avatarUrl: c.user.avatarUrl },
      })),
    };
  }

  /**
   * Ajoute un message au fil. Écriture ouverte aux 4 joueurs tant que le match n'est pas
   * tranché : c'est là qu'on s'explique avant de proposer un autre score.
   * ⚠️ Une fois validé ou annulé, la discussion est close.
   */
  async addComment(matchId: string, userId: string, body: string): Promise<void> {
    const trimmed = (body ?? '').trim();
    if (!trimmed || trimmed.length > 1000) throw new Error('VALIDATION_ERROR');
    const match = await this.assertMatchAccess(matchId, userId);
    if (match.status !== 'PENDING' && match.status !== 'DISPUTED') throw new Error('MATCH_NOT_PENDING');
    await prisma.matchComment.create({ data: { matchId, userId, body: trimmed } });
    this.safeNotify(() => notifyNewMatchComment(matchId, userId));
  }

  /**
   * Tranche tous les matchs PENDING dont l'échéance est passée. Renvoie le nombre traités.
   *
   *  - sans désaccord (`disputedAt` nul) : le score est VALIDÉ, comme si l'autre équipe l'avait
   *    confirmé — le silence vaut accord ;
   *  - avec désaccord (les deux équipes ont proposé un score, aucune n'a accepté celui de
   *    l'autre) : le match est ANNULÉ, il ne compte pour personne (décision d'Emil du
   *    2026-09-22). Le club n'arbitre plus.
   */
  async autoValidateDue(now: Date): Promise<number> {
    const due = await prisma.match.findMany({
      where: { status: 'PENDING', confirmDeadline: { lte: now } },
      // Du plus ANCIEN au plus récent : `finalize` remet l'historique dans l'ordre dès qu'un
      // match arrive à contretemps, et un lot traité en désordre le ferait rejouer une fois par
      // match. C'est le seul endroit où l'ordre de traitement nous appartient — ailleurs, c'est
      // le joueur qui décide quand il confirme.
      orderBy: { playedAt: 'asc' },
      select: { id: true, disputedAt: true },
    });
    let done = 0;
    for (const m of due) {
      try {
        if (m.disputedAt) await this.cancelForNoAgreement(m.id, now);
        else await this.finalize(m.id);
        done++;
      } catch (err) { console.error(`[match] échéance ${m.id} échouée:`, (err as Error).message); }
    }
    return done;
  }

  /**
   * Annule un match dont les deux équipes n'ont pas trouvé d'accord à l'échéance.
   * ⚠️ `updateMany` conditionné sur PENDING : une confirmation arrivée à la dernière seconde
   * l'emporte, et le match n'est ni annulé ni notifié.
   * ⚠️ Aucun niveau à toucher : un match PENDING n'a jamais été appliqué.
   */
  private async cancelForNoAgreement(matchId: string, now: Date): Promise<void> {
    const { count } = await prisma.match.updateMany({
      where: { id: matchId, status: 'PENDING' },
      data: { status: 'CANCELLED', cancelledAt: now, cancelledReason: NO_AGREEMENT_REASON },
    });
    if (count === 0) return;
    this.safeNotify(() => notifyMatchNoAgreement(matchId));
  }

  /**
   * Relance MANUELLE des joueurs qui n'ont pas encore validé un match PENDING. Ouvert à tout
   * joueur du match ; ne notifie que les joueurs encore en attente, hors l'émetteur ; anti-spam
   * 1 relance / 12 h PAR MATCH (fail-open si Redis KO).
   */
  async remind(matchId: string, byUserId: string): Promise<{ reminded: number }> {
    const match = await prisma.match.findUnique({
      where: { id: matchId },
      select: { status: true, players: { select: { userId: true, confirmation: true } } },
    });
    if (!match) throw new Error('MATCH_NOT_FOUND');
    if (!match.players.some((p) => p.userId === byUserId)) throw new Error('NOT_A_MATCH_PLAYER');
    if (match.status !== 'PENDING') throw new Error('MATCH_NOT_PENDING');

    const recipients = match.players
      .filter((p) => p.confirmation === 'PENDING' && p.userId !== byUserId)
      .map((p) => p.userId);
    if (recipients.length === 0) return { reminded: 0 };

    await assertRateLimit('match:remind', matchId, 1, 12 * 3600);
    this.safeNotify(() => notifyMatchReminder(matchId, recipients));
    return { reminded: recipients.length };
  }

  /** Annulation staff d'un match (scopée club). Motif obligatoire. Recalcule les niveaux si le match était confirmé. */
  async voidMatch(matchId: string, clubId: string, staffUserId: string, reason: string): Promise<void> {
    const trimmed = (reason ?? '').trim();
    if (!trimmed || trimmed.length > 200) throw new Error('VALIDATION_ERROR');

    await serializableTx(async (tx) => {
      const match = await tx.match.findUnique({
        where: { id: matchId },
        select: { clubId: true, sportId: true, status: true, ratingsAppliedAt: true, players: { select: { userId: true } } },
      });
      if (!match || match.clubId !== clubId) throw new Error('MATCH_NOT_FOUND');
      if (match.status === 'CANCELLED') throw new Error('ALREADY_CANCELLED');

      await tx.match.update({
        where: { id: matchId },
        data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledByUserId: staffUserId, cancelledReason: trimmed },
      });
      await tx.matchPlayer.updateMany({ where: { matchId }, data: { ratingBefore: null, ratingAfter: null } });

      if (match.ratingsAppliedAt) {
        await recomputeSportRatings(tx, match.sportId, match.players.map((p) => p.userId));
      }
    });
  }

  /** Finalise un match confirmé : applique Glicko aux 4 joueurs (idempotent, transaction Serializable). */
  async finalize(matchId: string): Promise<void> {
    // Les niveaux ont-ils réellement bougé ? Faux pour une amicale, un club au niveau coupé, un
    // match annulé ou déjà appliqué — autant de sorties qui ne doivent prévenir personne.
    let niveauxAppliques = false;
    await serializableTx(async (tx) => {
      const match = await tx.match.findUnique({
        where: { id: matchId },
        include: {
          players: { select: { userId: true, team: true } },
          club: { select: { levelSystemEnabled: true } },
        },
      });
      if (!match) throw new Error('MATCH_NOT_FOUND');
      if (match.ratingsAppliedAt) return; // déjà appliqué → idempotent
      if (match.status === 'CANCELLED') return; // ne jamais appliquer un match annulé
      // Amicale — ou club au niveau désactivé APRÈS la saisie (la création est déjà
      // bloquée LEVEL_SYSTEM_DISABLED) : on confirme le résultat mais on n'applique
      // JAMAIS le niveau. ratingsAppliedAt reste null → voidMatch ne recalculera rien.
      if (!match.competitive || match.club?.levelSystemEnabled === false) {
        if (match.status !== 'CONFIRMED') {
          await tx.match.update({ where: { id: matchId }, data: { status: 'CONFIRMED' } });
        }
        return;
      }

      const playedAt = match.playedAt;
      const states: (TeamPlayer & { userId: string; before: number })[] = [];
      for (const p of match.players) {
        const existing = await tx.playerRating.findUnique({
          where: { userId_sportId: { userId: p.userId, sportId: match.sportId } },
        });
        const base = existing
          ? { rating: existing.rating, rd: existing.rd, volatility: existing.volatility, last: existing.lastMatchAt }
          : { rating: levelToRating(SKIP_DEFAULT_LEVEL), rd: DEFAULT_RD, volatility: DEFAULT_VOLATILITY, last: null as Date | null };
        const days = base.last ? Math.max(0, (playedAt.getTime() - base.last.getTime()) / 86400000) : 0;
        const decayed = decayForInactivity({ rating: base.rating, rd: base.rd, volatility: base.volatility }, days);
        states.push({ ...decayed, team: p.team as 1 | 2, userId: p.userId, before: ratingToLevel(decayed.rating) });
      }

      const updated = applyMatchRatings(states, match.sets as unknown as [number, number][]);

      for (let i = 0; i < states.length; i++) {
        const s = states[i];
        const u = updated[i];
        const displayLevel = ratingToLevel(u.rating);
        await tx.playerRating.upsert({
          where: { userId_sportId: { userId: s.userId, sportId: match.sportId } },
          create: {
            userId: s.userId, sportId: match.sportId,
            rating: u.rating, rd: u.rd, volatility: u.volatility,
            displayLevel, isProvisional: isProvisional(u.rd),
            matchesPlayed: 1, lastMatchAt: playedAt, initialSelfLevel: null,
          },
          update: {
            rating: u.rating, rd: u.rd, volatility: u.volatility,
            displayLevel, isProvisional: isProvisional(u.rd),
            matchesPlayed: { increment: 1 }, lastMatchAt: playedAt,
          },
        });
        await tx.matchPlayer.update({
          where: { matchId_userId: { matchId, userId: s.userId } },
          data: { ratingBefore: s.before, ratingAfter: displayLevel },
        });
      }

      await tx.match.update({
        where: { id: matchId },
        data: { status: 'CONFIRMED', ratingsAppliedAt: new Date() },
      });
      niveauxAppliques = true;

      // Un match se confirme jusqu'à 72 h après avoir été joué : on applique donc COURAMMENT
      // un match plus ancien qu'un autre déjà appliqué. Glicko dépend de l'ordre — le laisser
      // suivre l'ordre de CONFIRMATION ferait dépendre le niveau de qui a validé quand, et
      // brouillerait la courbe de progression, rangée par date de JEU. On remet l'historique
      // dans l'ordre, ce qui réconcilie du même coup ce calcul avec `replayRatings`.
      // ⚠️ APRÈS l'update ci-dessus : sans `ratingsAppliedAt` posé, le rejeu ignorerait ce
      // match et défferait ce qu'on vient d'écrire.
      const posterieurDejaApplique = await tx.match.findFirst({
        where: {
          sportId: match.sportId, status: 'CONFIRMED', competitive: true,
          ratingsAppliedAt: { not: null },
          playedAt: { gt: playedAt },
        },
        select: { id: true },
      });
      if (posterieurDejaApplique) {
        await recomputeSportRatings(tx, match.sportId);
      }
    });

    // APRÈS le commit, et best-effort : le niveau ne bougeait jusqu'ici qu'en silence, mais une
    // notification ne doit jamais défaire un match appliqué. Lue en base, donc juste même quand
    // le rejeu de remise en ordre vient de réécrire les niveaux.
    if (niveauxAppliques) this.safeNotify(() => notifyLevelChanged(matchId));
  }
}

/** Singleton partagé (routes + tests). */
export const matchService = new MatchService();
