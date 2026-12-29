import { prisma } from '../../db/prisma';
import { serializableTx } from '../../db/serializable';
import { isUndeliverable } from '../../email/mailer';
import { notifyTournamentConvocations } from '../../email/notifications';
import { reportError } from '../../observability/reportError';
import { occupiesSpotWhere } from '../tournament/registrationPayment';
import {
  DEFAULT_MATCH_MINUTES, needsSending, parseClubLocal, planConvocations, toClubLocal, type PlanMatch,
} from './convocations';
import { DEFAULT_SCORE_FORMAT, SCORE_FORMATS } from './scoreFormat';

export interface ConvocationRow {
  regId: string;
  players: [string, string];
  /** Heure posée, à l'heure du club (`yyyy-MM-ddTHH:mm`) ; null = pas encore d'heure. */
  at: string | null;
  /** Heure que les joueurs connaissent ; null = pas prévenus. */
  sentFor: string | null;
  toSend: boolean;
  /** « Vous venez toujours ? » : null = pas de réponse. */
  answer: 'CONFIRMED' | 'DECLINED' | null;
  /** Joueurs sans adresse mail utilisable : quelqu'un doit les prévenir de vive voix. */
  unreachable: string[];
}

export interface ConvocationsView {
  /** Tournoi publié, ni annulé ni terminé. */
  canSend: boolean;
  /** Les paires reçoivent-elles la question « vous venez toujours ? » (J-6, J-3) ? */
  askParticipation: boolean;
  /** Le tirage existe : les heures suivent l'ordre des matchs. */
  drawn: boolean;
  defaults: { start: string; matchMinutes: number; courts: number };
  rows: ConvocationRow[];
}

const fullName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`.trim();
const PLAYER = { select: { firstName: true, lastName: true, email: true } } as const;

/**
 * Convocations — CŒUR PARTAGÉ sans gate, comme `TournamentDrawService` : les deux portes
 * (juge-arbitre et back-office) posent l'autorité.
 *
 * ⚠️ `convocationAt` est un BROUILLON : seul `convocationSentFor` est montré aux joueurs. Le J/A
 * peut donc retoucher ses heures sans qu'une paire lise un horaire qu'on ne lui a pas annoncé.
 */
export class ConvocationService {
  private async load(clubId: string, tournamentId: string) {
    const t = await prisma.tournament.findFirst({
      where: { id: tournamentId, clubId },
      select: {
        id: true, status: true, drawStatus: true, scoreFormat: true, startTime: true, clubSportId: true, askParticipation: true,
        club: { select: { timezone: true } },
      },
    });
    if (!t) throw new Error('TOURNAMENT_NOT_FOUND');
    return { ...t, timezone: t.club.timezone || 'Europe/Paris' };
  }

  private assertEditable(t: { status: string; drawStatus: string }) {
    if (t.status === 'CANCELLED') throw new Error('TOURNAMENT_CANCELLED');
    if (t.drawStatus === 'COMPLETED') throw new Error('CONVOCATION_CLOSED');
  }

  /** Terrains bloqués pour ce tournoi, sinon les terrains actifs du club pour ce sport. */
  private async defaultCourts(tournamentId: string, clubId: string, clubSportId: string): Promise<number> {
    const blocked = await prisma.reservation.findMany({
      where: { tournamentId, status: { not: 'CANCELLED' } },
      select: { resourceId: true },
      distinct: ['resourceId'],
    });
    if (blocked.length > 0) return blocked.length;
    return Math.max(1, await prisma.resource.count({ where: { clubId, clubSportId, isActive: true } }));
  }

  async getView(clubId: string, tournamentId: string): Promise<ConvocationsView> {
    const t = await this.load(clubId, tournamentId);
    const [regs, courts] = await Promise.all([
      prisma.tournamentRegistration.findMany({
        where: { tournamentId, ...occupiesSpotWhere(new Date()) },
        orderBy: { createdAt: 'asc' },
        select: { id: true, convocationAt: true, convocationSentFor: true, participationAnswer: true, captain: PLAYER, partner: PLAYER },
      }),
      this.defaultCourts(tournamentId, clubId, t.clubSportId),
    ]);
    // Par heure, puis par ordre d'inscription (tri stable) ; les paires sans heure à la fin.
    const sorted = [...regs].sort((a, b) =>
      (a.convocationAt?.getTime() ?? Infinity) === (b.convocationAt?.getTime() ?? Infinity) ? 0
        : (a.convocationAt?.getTime() ?? Infinity) - (b.convocationAt?.getTime() ?? Infinity));
    const format = SCORE_FORMATS[t.scoreFormat] ?? SCORE_FORMATS[DEFAULT_SCORE_FORMAT];
    return {
      canSend: t.status === 'PUBLISHED' && t.drawStatus !== 'COMPLETED',
      askParticipation: t.askParticipation !== false,
      drawn: t.drawStatus !== 'NONE',
      defaults: {
        start: toClubLocal(t.startTime, t.timezone),
        matchMinutes: DEFAULT_MATCH_MINUTES[format.family],
        courts,
      },
      rows: sorted.map((r) => ({
        regId: r.id,
        players: [fullName(r.captain), fullName(r.partner)],
        at: r.convocationAt && toClubLocal(r.convocationAt, t.timezone),
        sentFor: r.convocationSentFor && toClubLocal(r.convocationSentFor, t.timezone),
        toSend: needsSending(r),
        answer: r.participationAnswer as ConvocationRow['answer'],
        unreachable: [r.captain, r.partner].filter((u) => !u.email || isUndeliverable(u.email)).map(fullName),
      })),
    };
  }

  /** Propose une heure à CHAQUE paire (remplace les heures posées ; rien n'est envoyé). */
  async plan(
    clubId: string, tournamentId: string,
    body: { start?: unknown; matchMinutes?: unknown; courts?: unknown },
  ): Promise<ConvocationsView> {
    const t = await this.load(clubId, tournamentId);
    this.assertEditable(t);
    const start = parseClubLocal(body.start, t.timezone);
    const { matchMinutes, courts } = body;
    if (!Number.isInteger(matchMinutes) || (matchMinutes as number) < 5 || (matchMinutes as number) > 240) throw new Error('VALIDATION_ERROR');
    if (!Number.isInteger(courts) || (courts as number) < 1 || (courts as number) > 50) throw new Error('VALIDATION_ERROR');

    await serializableTx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
      const regs = await tx.tournamentRegistration.findMany({
        where: { tournamentId, ...occupiesSpotWhere(new Date()) }, select: { id: true },
      });
      const matches: PlanMatch[] = await tx.tournamentMatch.findMany({
        where: { tournamentId, round: { lte: 2 } },
        select: {
          id: true, round: true, position: true, teamARegistrationId: true, teamBRegistrationId: true,
          teamABye: true, teamBBye: true, winnerToMatchId: true,
        },
      });
      const times = planConvocations({
        regIds: regs.map((r) => r.id), matches, start,
        matchMinutes: matchMinutes as number, courts: courts as number,
      });
      for (const [id, at] of times) {
        await tx.tournamentRegistration.update({ where: { id }, data: { convocationAt: at } });
      }
    }, { timeout: 10_000 });
    return this.getView(clubId, tournamentId);
  }

  /** Demander (ou non) aux paires si elles viennent. */
  async setAsk(clubId: string, tournamentId: string, ask: unknown): Promise<ConvocationsView> {
    if (typeof ask !== 'boolean') throw new Error('VALIDATION_ERROR');
    const t = await this.load(clubId, tournamentId);
    this.assertEditable(t);
    await prisma.tournament.update({ where: { id: tournamentId }, data: { askParticipation: ask } });
    return this.getView(clubId, tournamentId);
  }

  /** Corrige l'heure d'une seule paire. */
  async setTime(clubId: string, tournamentId: string, regId: string, at: unknown): Promise<ConvocationsView> {
    const t = await this.load(clubId, tournamentId);
    this.assertEditable(t);
    const { count } = await prisma.tournamentRegistration.updateMany({
      where: { id: regId, tournamentId, status: 'CONFIRMED' },
      data: { convocationAt: parseClubLocal(at, t.timezone) },
    });
    if (count === 0) throw new Error('REGISTRATION_NOT_FOUND');
    return this.getView(clubId, tournamentId);
  }

  /**
   * Prévient les paires dont l'heure est nouvelle ou a changé — et elles seules.
   *
   * ⚠️ Marquées envoyées SOUS LE VERROU, avant l'envoi : deux clics (ou le J/A et le club en même
   * temps) ne partent pas en double. L'envoi suit la transaction, sans retenir la réponse.
   */
  async send(clubId: string, tournamentId: string, actorUserId: string): Promise<ConvocationsView & { sent: number }> {
    const t = await this.load(clubId, tournamentId);
    this.assertEditable(t);
    if (t.status !== 'PUBLISHED') throw new Error('TOURNAMENT_NOT_OPEN');

    const notified = await serializableTx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
      const now = new Date();
      const due = (await tx.tournamentRegistration.findMany({
        where: { tournamentId, ...occupiesSpotWhere(now) },
        select: { id: true, convocationAt: true, convocationSentFor: true, participationAnswer: true },
      })).filter(needsSending);
      if (due.length === 0) throw new Error('CONVOCATION_NOTHING_TO_SEND');
      // Une heure déjà passée est une faute de saisie : on ne la diffuse pas.
      if (due.some((r) => r.convocationAt! < now)) throw new Error('CONVOCATION_PAST');
      for (const r of due) {
        await tx.tournamentRegistration.update({ where: { id: r.id }, data: { convocationSentFor: r.convocationAt } });
      }
      await tx.tournamentLogEntry.create({
        data: { tournamentId, actorUserId, kind: 'CONVOCATIONS_SENT', data: { count: due.length } },
      });
      return due.map((r) => ({ id: r.id, changed: r.convocationSentFor !== null }));
    }, { timeout: 10_000 });

    void notifyTournamentConvocations(notified).catch((e) => reportError(e, { source: 'notify:tournament-convocations' }));
    return { ...(await this.getView(clubId, tournamentId)), sent: notified.length };
  }
}
