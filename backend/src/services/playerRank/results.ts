import { prisma } from '../../db/prisma';
import { fftPoints } from '../tournamentDraw/fftPoints';

export type PadelResult = {
  tournamentId: string; name: string; date: string; category: string; club: { name: string; slug: string };
  partner: string; place: number; teams: number | null;
  /** Barème FFT de la catégorie ; `null` si aucune table ne répond (jamais zéro). */
  points: number | null;
};

/**
 * Mon palmarès : les tournois joués DANS Palova, une fois ma place connue. ⚠️ Les tournois joués
 * ailleurs n'y sont pas, et l'écran le dit : aucune source ne les donne.
 */
export async function padelResultsFor(userId: string): Promise<PadelResult[]> {
  const regs = await prisma.tournamentRegistration.findMany({
    where: {
      status: 'CONFIRMED', OR: [{ captainUserId: userId }, { partnerUserId: userId }],
      tournament: { status: { not: 'CANCELLED' }, drawStatus: { in: ['RUNNING', 'COMPLETED'] }, clubSport: { sport: { key: 'padel' } } },
    },
    select: {
      id: true, captainUserId: true,
      captain: { select: { firstName: true, lastName: true } }, partner: { select: { firstName: true, lastName: true } },
      tournament: {
        select: {
          id: true, name: true, startTime: true, category: true, gender: true, drawConfig: true,
          club: { select: { name: true, slug: true } },
          // Les matchs qui donnent une place, comme `ranking()` du tableau.
          matches: {
            where: { winner: { not: null }, winnerRank: { not: null } },
            select: { teamARegistrationId: true, teamBRegistrationId: true, winner: true, winnerRank: true, loserRank: true },
          },
        },
      },
    },
  });
  return regs.flatMap((r): PadelResult[] => {
    const t = r.tournament;
    const final = t.matches.find((m) => m.teamARegistrationId === r.id || m.teamBRegistrationId === r.id);
    if (!final) return [];
    const place = final.winner === (final.teamARegistrationId === r.id ? 1 : 2) ? final.winnerRank : final.loserRank;
    if (place == null) return [];
    const count = (t.drawConfig as { teamCount?: unknown } | null)?.teamCount;
    const teams = typeof count === 'number' ? count : null;
    const mate = r.captainUserId === userId ? r.partner : r.captain;
    return [{
      tournamentId: t.id, name: t.name, date: t.startTime.toISOString(), category: t.category, club: t.club,
      partner: `${mate.firstName} ${mate.lastName}`.trim(), place, teams,
      points: teams === null ? null : fftPoints(t.category, t.gender, teams, place),
    }];
  }).sort((a, b) => b.date.localeCompare(a.date));
}
