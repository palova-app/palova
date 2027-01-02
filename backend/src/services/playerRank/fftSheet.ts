import { prisma } from '../../db/prisma';
import { FftRankingService, READABLE_IMPORT } from '../fftRanking/fftRanking.service';

const fft = new FftRankingService();
const MAX_CLUBS = 5;

export type FftPlace = { name: string; rank: number; total: number };
export type FftSheet = {
  month: string; rank: number; total: number;
  /** `null` : le classement chargé ne donne pas les points. */
  points: number | null;
  evolution: string; tournaments: number;
  league: FftPlace;
  /** Parmi les membres du club reliés à leur fiche FFT : ce n'est PAS le rang au club selon la FFT. */
  clubs: FftPlace[];
  /** Le meilleur rang des mois chargés. `null` avec un seul mois : il ne dirait rien. */
  best: { rank: number; month: string } | null;
  /** Du plus ancien au plus récent. */
  history: { month: string; rank: number }[];
};

/**
 * Mes chiffres officiels, quand un classement lisible est chargé et que ma fiche y est trouvée.
 * ⚠️ `null` sinon : rien n'est estimé. Le département n'y est pas, aucune source ne le donne.
 */
export async function fftSheetFor(userId: string): Promise<FftSheet | null> {
  const { ranking, state } = await fft.stateFor(userId);
  if (!ranking || state.kind !== 'LINKED') return null;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      sex: true, fftLink: { select: { sex: true } },
      clubMemberships: {
        where: { status: 'ACTIVE', club: { clubSports: { some: { sport: { key: 'padel' } } } } },
        orderBy: { createdAt: 'asc' }, take: MAX_CLUBS, select: { club: { select: { id: true, name: true } } },
      },
    },
  });
  const sex = user?.fftLink?.sex ?? user?.sex;
  if (!user || !sex) return null;

  const { entry } = state;
  const imports = await prisma.fftRankingImport.findMany({
    where: { sex, ...READABLE_IMPORT }, orderBy: { month: 'desc' }, select: { id: true, month: true, rowCount: true },
  });
  const imp = imports.find((i) => i.month === ranking.month);
  if (!imp) return null;
  const mine = { lastName: entry.lastName, firstName: entry.firstName, league: entry.league };
  const inLeague = { importId: imp.id, league: entry.league };
  const [rows, ahead, leagueTotal, clubs] = await Promise.all([
    prisma.fftRankingEntry.findMany({
      where: { importId: { in: imports.map((i) => i.id) }, ...mine }, select: { importId: true, rank: true, points: true },
    }),
    prisma.fftRankingEntry.count({ where: { ...inLeague, rank: { lt: entry.rank } } }),
    prisma.fftRankingEntry.count({ where: inLeague }),
    clubPlaces(userId, entry.rank, sex, user.clubMemberships.map((m) => m.club)),
  ]);

  // ⚠️ Un homonyme de la même ligue, un mois donné : ce mois ne compte pas, il pourrait être le sien.
  const months = imports.flatMap((i) => {
    const same = rows.filter((r) => r.importId === i.id);
    return same.length === 1 ? [{ month: i.month, rank: same[0].rank }] : [];
  });
  const current = rows.filter((r) => r.importId === imp.id);
  return {
    month: ranking.month, rank: entry.rank, total: imp.rowCount,
    points: current.length === 1 && current[0].points > 0 ? current[0].points : null,
    evolution: entry.evolution, tournaments: entry.tournaments,
    league: { name: entry.league, rank: ahead + 1, total: leagueTotal },
    clubs,
    best: months.length > 1 ? months.reduce((a, b) => (b.rank < a.rank ? b : a)) : null,
    history: months.reverse(),
  };
}

async function clubPlaces(userId: string, rank: number, sex: 'MALE' | 'FEMALE', clubs: { id: string; name: string }[]): Promise<FftPlace[]> {
  if (clubs.length === 0) return [];
  const members = await prisma.clubMembership.findMany({
    // Hommes et femmes ont deux classements : leurs rangs ne se comparent pas.
    where: { clubId: { in: clubs.map((c) => c.id) }, status: 'ACTIVE', user: { sex } }, select: { clubId: true, userId: true },
  });
  const hints = await fft.ranksFor(members.map((m) => m.userId));
  return clubs.flatMap((c) => {
    const others = members.filter((m) => m.clubId === c.id && m.userId !== userId)
      .map((m) => hints.get(m.userId)).filter((h) => h?.confirmed);
    // Seul classé de son club : « 1er sur 1 » ne dirait rien.
    return others.length === 0 ? [] : [{ name: c.name, rank: others.filter((h) => h!.rank < rank).length + 1, total: others.length + 1 }];
  });
}
