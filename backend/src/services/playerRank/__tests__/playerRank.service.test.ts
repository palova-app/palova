import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { PlayerRankService, currentPublication, isRankJump, sharingState } from '../playerRank.service';

const svc = new PlayerRankService();
const NOW = new Date('2026-12-31T10:00:00Z');
const user = (over: object = {}) => ({ birthDate: new Date('1990-05-01'), shareDeclaredRank: false, rankGoal: null, ...over }) as any;

beforeEach(() => {
  prismaMock.user.findUnique.mockResolvedValue(user());
  prismaMock.playerDeclaredRank.findMany.mockResolvedValue([]);
});

describe('règles', () => {
  it('garde le mois précédent jusqu’au jour de sortie', () => {
    expect(currentPublication(new Date('2027-01-04T22:00:00Z')).month).toBe('2026-12');
    expect(currentPublication(new Date('2027-01-05T08:00:00Z')).month).toBe('2027-01');
  });
  it('majeur le jour de ses 18 ans, privé sans date de naissance', () => {
    expect(sharingState(new Date('2008-12-31'), NOW)).toBe('ALLOWED');
    expect(sharingState(new Date('2009-01-01'), NOW)).toBe('MINOR');
    expect(sharingState(null, NOW)).toBe('BIRTHDATE_REQUIRED');
  });
  it('repère une probable faute de frappe, pas un petit rang qui bouge', () => {
    expect(isRankJump(8013, 798)).toBe(true);
    expect(isRankJump(8013, 7982)).toBe(false);
    expect(isRankJump(40, 100)).toBe(false);
  });
});

describe('licencié', () => {
  it('non sans numéro ni rang, oui avec un numéro de licence', async () => {
    expect((await svc.get('u1', NOW)).licensed).toBe(false);
    prismaMock.clubMembership.findFirst.mockResolvedValue({ id: 'm1' } as any);
    expect((await svc.get('u1', NOW)).licensed).toBe(true);
  });
  it('oui dès qu’un rang est saisi', async () => {
    prismaMock.playerDeclaredRank.findMany.mockResolvedValue([{ month: '2026-12', rank: 7982 }] as any);
    expect((await svc.get('u1', NOW)).licensed).toBe(true);
  });
});

describe('saveRank', () => {
  it('enregistre le rang du mois', async () => {
    await svc.saveRank('u1', { month: '2026-12', rank: 7982 }, NOW);
    expect(prismaMock.playerDeclaredRank.upsert).toHaveBeenCalledWith({
      where: { userId_month: { userId: 'u1', month: '2026-12' } },
      create: { userId: 'u1', month: '2026-12', rank: 7982 }, update: { rank: 7982 },
    });
  });
  it.each([['2027-01'], ['2025-12']])('refuse %s, pas encore sorti ou trop vieux', async (month) => {
    await expect(svc.saveRank('u1', { month, rank: 10 }, NOW)).rejects.toThrow('RANK_MONTH_UNAVAILABLE');
  });
  it.each([[0], [1.5], ['7982'], [null], [2_000_000]])('refuse le rang %p', async (rank) => {
    await expect(svc.saveRank('u1', { month: '2026-12', rank }, NOW)).rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.playerDeclaredRank.upsert).not.toHaveBeenCalled();
  });
  it('fait confirmer un écart énorme, puis l’accepte', async () => {
    prismaMock.playerDeclaredRank.findMany.mockResolvedValue([{ month: '2026-11', rank: 8013 }] as any);
    await expect(svc.saveRank('u1', { month: '2026-12', rank: 798 }, NOW)).rejects.toThrow('RANK_JUMP_UNCONFIRMED');
    await svc.saveRank('u1', { month: '2026-12', rank: 798, confirmed: true }, NOW);
    expect(prismaMock.playerDeclaredRank.upsert).toHaveBeenCalledTimes(1);
  });
});

describe('partage', () => {
  it('refusé à un mineur', async () => {
    prismaMock.user.findUnique.mockResolvedValue(user({ birthDate: new Date('2012-01-01') }));
    await expect(svc.saveSettings('u1', { shared: true }, NOW)).rejects.toThrow('RANK_SHARING_NOT_ALLOWED');
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });
  it('un réglage ancien ne montre pas le rang si la date de naissance a disparu', async () => {
    prismaMock.user.findUnique.mockResolvedValue(user({ birthDate: null, shareDeclaredRank: true }));
    expect(await svc.get('u1', NOW)).toMatchObject({ shared: false, sharing: 'BIRTHDATE_REQUIRED' });
  });
  it('objectif : enregistré, effacé', async () => {
    await svc.saveSettings('u1', { goal: 5000 }, NOW);
    await svc.saveSettings('u1', { goal: null }, NOW);
    expect(prismaMock.user.update.mock.calls.map(([a]) => a.data)).toEqual([{ rankGoal: 5000 }, { rankGoal: null }]);
  });
});
