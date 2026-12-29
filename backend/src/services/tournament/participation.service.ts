import { prisma } from '../../db/prisma';
import { notifyParticipationDeclined } from '../../email/notifications';
import { reportError } from '../../observability/reportError';

export type ParticipationAnswer = 'CONFIRMED' | 'DECLINED';

/**
 * « Vous venez toujours ? » — la réponse d'une paire, donnée par l'un OU l'autre des joueurs.
 *
 * ⚠️ `DECLINED` n'annule RIEN : à J-6 les inscriptions sont en général closes, et annuler touche au
 * remboursement, à la liste d'attente et au tableau. Le juge-arbitre est prévenu, il décide.
 */
export class ParticipationService {
  async answer(tournamentId: string, userId: string, answer: unknown): Promise<{ answer: ParticipationAnswer }> {
    if (answer !== 'CONFIRMED' && answer !== 'DECLINED') throw new Error('VALIDATION_ERROR');
    const reg = await prisma.tournamentRegistration.findFirst({
      where: { tournamentId, status: 'CONFIRMED', OR: [{ captainUserId: userId }, { partnerUserId: userId }] },
      select: { id: true, tournament: { select: { status: true, startTime: true, drawStatus: true } } },
    });
    if (!reg) throw new Error('NOT_REGISTERED');
    const t = reg.tournament;
    if (t.status !== 'PUBLISHED' || t.startTime <= new Date() || t.drawStatus === 'RUNNING' || t.drawStatus === 'COMPLETED') {
      throw new Error('PARTICIPATION_CLOSED');
    }
    // Conditionnel : deux clics (ou les deux joueurs) ne préviennent le J/A qu'une fois.
    const { count } = await prisma.tournamentRegistration.updateMany({
      where: { id: reg.id, OR: [{ participationAnswer: null }, { participationAnswer: { not: answer } }] },
      data: { participationAnswer: answer, participationAnsweredAt: new Date() },
    });
    if (count > 0 && answer === 'DECLINED') {
      void notifyParticipationDeclined(reg.id).catch((e) => reportError(e, { source: 'notify:participation-declined' }));
    }
    return { answer };
  }
}
