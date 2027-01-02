import { DateTime } from 'luxon';
import { prisma } from '../../db/prisma';
import { validateRankPoints } from '../tournamentDraw/pairWeight';
import { daysSince, monthOf, monthsBefore, nextFftPublication, publicationFor, type FftPublication } from '../fftRanking/fftCalendar';

/** Un an d'historique, comme la durée de vie d'un résultat au classement. */
export const DECLARED_MONTHS = 12;

export type DeclaredRank = { month: string; rank: number };
export type SharingState = 'ALLOWED' | 'MINOR' | 'BIRTHDATE_REQUIRED';
export type MyPadel = {
  /** Le dernier classement sorti : c'est lui que le joueur recopie. */
  current: FftPublication;
  next: FftPublication;
  oldestMonth: string;
  /** Du plus ancien au plus récent. */
  ranks: DeclaredRank[];
  goal: number | null;
  shared: boolean;
  sharing: SharingState;
  /** Un numéro de licence chez un club, ou déjà un rang : sans licence, pas de rang FFT. */
  licensed: boolean;
};

/** Le dernier mois PUBLIÉ : avant le jour de sortie, c'est encore celui d'avant. */
export function currentPublication(now: Date): FftPublication {
  const pub = publicationFor(monthOf(now));
  return daysSince(pub.date, now) >= 0 ? pub : publicationFor(monthsBefore(pub.month, 1));
}

/** Sans date de naissance, on ne sait pas si le joueur est mineur : son rang reste privé. */
export function sharingState(birthDate: Date | null, now: Date): SharingState {
  if (!birthDate) return 'BIRTHDATE_REQUIRED';
  const born = DateTime.fromJSDate(birthDate, { zone: 'utc' }).toISODate()!;
  const today = DateTime.fromJSDate(now).setZone('Europe/Paris').toISODate()!;
  return DateTime.fromISO(born).plus({ years: 18 }).toISODate()! <= today ? 'ALLOWED' : 'MINOR';
}

/** Un rang qui double ou se divise par deux ressemble à une faute de frappe : on fait confirmer. */
export function isRankJump(before: number, after: number): boolean {
  const [low, high] = before < after ? [before, after] : [after, before];
  return high > low * 2 && high - low > 500;
}

/**
 * Le rang que le joueur recopie lui-même. ⚠️ Déclaratif : jamais présenté comme officiel, et
 * jamais repris tout seul comme tête de série d'un tournoi.
 */
export class PlayerRankService {
  async get(userId: string, now = new Date()): Promise<MyPadel> {
    const current = currentPublication(now);
    const oldestMonth = monthsBefore(current.month, DECLARED_MONTHS - 1);
    const [user, ranks, licence] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { birthDate: true, shareDeclaredRank: true, rankGoal: true } }),
      prisma.playerDeclaredRank.findMany({
        where: { userId, month: { gte: oldestMonth } }, orderBy: { month: 'asc' }, select: { month: true, rank: true },
      }),
      prisma.clubMembership.findFirst({
        where: { userId, status: 'ACTIVE', membershipNo: { not: null }, NOT: { membershipNo: '' } }, select: { id: true },
      }),
    ]);
    if (!user) throw new Error('USER_NOT_FOUND');
    const sharing = sharingState(user.birthDate, now);
    return {
      current, next: nextFftPublication(current.month), oldestMonth, ranks, goal: user.rankGoal,
      shared: user.shareDeclaredRank && sharing === 'ALLOWED', sharing,
      licensed: ranks.length > 0 || !!licence,
    };
  }

  async saveRank(userId: string, input: { month?: unknown; rank?: unknown; confirmed?: unknown }, now = new Date()): Promise<MyPadel> {
    const { month, rank } = input;
    const current = currentPublication(now).month;
    if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('VALIDATION_ERROR');
    if (month > current || month < monthsBefore(current, DECLARED_MONTHS - 1)) throw new Error('RANK_MONTH_UNAVAILABLE');
    if (typeof rank !== 'number') throw new Error('VALIDATION_ERROR');
    validateRankPoints(rank);

    if (input.confirmed !== true) {
      const others = await prisma.playerDeclaredRank.findMany({ where: { userId, NOT: { month } }, orderBy: { month: 'asc' } });
      const near = others.filter((o) => o.month < month).pop() ?? others.find((o) => o.month > month);
      if (near && isRankJump(near.rank, rank)) throw new Error('RANK_JUMP_UNCONFIRMED');
    }
    await prisma.playerDeclaredRank.upsert({
      where: { userId_month: { userId, month } }, create: { userId, month, rank }, update: { rank },
    });
    return this.get(userId, now);
  }

  async deleteRank(userId: string, month: string, now = new Date()): Promise<MyPadel> {
    await prisma.playerDeclaredRank.deleteMany({ where: { userId, month } });
    return this.get(userId, now);
  }

  async saveSettings(userId: string, input: { goal?: unknown; shared?: unknown }, now = new Date()): Promise<MyPadel> {
    const data: { rankGoal?: number | null; shareDeclaredRank?: boolean } = {};
    if (input.goal !== undefined) {
      if (input.goal !== null && typeof input.goal !== 'number') throw new Error('VALIDATION_ERROR');
      data.rankGoal = validateRankPoints(input.goal as number | null);
    }
    if (input.shared !== undefined) {
      if (typeof input.shared !== 'boolean') throw new Error('VALIDATION_ERROR');
      if (input.shared) {
        const user = await prisma.user.findUnique({ where: { id: userId }, select: { birthDate: true } });
        if (!user) throw new Error('USER_NOT_FOUND');
        if (sharingState(user.birthDate, now) !== 'ALLOWED') throw new Error('RANK_SHARING_NOT_ALLOWED');
      }
      data.shareDeclaredRank = input.shared;
    }
    await prisma.user.update({ where: { id: userId }, data });
    return this.get(userId, now);
  }
}
