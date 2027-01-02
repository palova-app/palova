import { prismaMock } from '../../../__mocks__/prisma';
import { FftRankingService } from '../../fftRanking/fftRanking.service';
import { fftSheetFor } from '../fftSheet';

const entry = { rank: 7982, lastName: 'MARTIN', firstName: 'Paul', nationality: 'FRA', league: 'OCCITANIE', tournaments: 30, evolution: '+31' };
const linked = { ranking: { month: '2026-12' }, state: { kind: 'LINKED', entry, confirmedBy: 'PLAYER' } } as any;
let state: jest.SpyInstance, ranks: jest.SpyInstance;
beforeEach(() => {
  state = jest.spyOn(FftRankingService.prototype, 'stateFor').mockResolvedValue(linked);
  ranks = jest.spyOn(FftRankingService.prototype, 'ranksFor').mockResolvedValue(new Map());
  prismaMock.user.findUnique.mockResolvedValue({ sex: 'MALE', fftLink: null, clubMemberships: [{ club: { id: 'c1', name: 'Arena' } }] } as any);
  prismaMock.fftRankingImport.findMany.mockResolvedValue([{ id: 'dec', month: '2026-12', rowCount: 166515 }, { id: 'nov', month: '2026-11', rowCount: 160000 }] as any);
  prismaMock.fftRankingEntry.findMany.mockResolvedValue([{ importId: 'dec', rank: 7982, points: 1220 }, { importId: 'nov', rank: 8013, points: 1100 }] as any);
  prismaMock.fftRankingEntry.count.mockResolvedValueOnce(699).mockResolvedValueOnce(12000);
  prismaMock.clubMembership.findMany.mockResolvedValue([{ clubId: 'c1', userId: 'me' }] as any);
});
afterEach(() => jest.restoreAllMocks());

it('France, ligue, points et meilleur classement', async () => {
  expect(await fftSheetFor('me')).toEqual({
    month: '2026-12', rank: 7982, total: 166515, points: 1220, evolution: '+31', tournaments: 30,
    league: { name: 'OCCITANIE', rank: 700, total: 12000 }, clubs: [], best: { rank: 7982, month: '2026-12' },
    history: [{ month: '2026-11', rank: 8013 }, { month: '2026-12', rank: 7982 }],
  });
});
it('au club : seulement les membres dont la fiche est sûre', async () => {
  prismaMock.clubMembership.findMany.mockResolvedValue(['me', 'a', 'b', 'c'].map((userId) => ({ clubId: 'c1', userId })) as any);
  ranks.mockResolvedValue(new Map([['a', { rank: 10, confirmed: true }], ['b', { rank: 9000, confirmed: true }], ['c', { rank: 1, confirmed: false }]]));
  expect((await fftSheetFor('me'))!.clubs).toEqual([{ name: 'Arena', rank: 2, total: 3 }]);
});
it('un homonyme dans la ligue : ni ses points, ni son meilleur rang', async () => {
  prismaMock.fftRankingEntry.findMany.mockResolvedValue([
    { importId: 'dec', rank: 7982, points: 0 }, { importId: 'nov', rank: 12, points: 1 }, { importId: 'nov', rank: 8013, points: 1 }] as any);
  expect(await fftSheetFor('me')).toMatchObject({ points: null, best: null });
});
it('fiche pas trouvée : rien, et rien d’inventé', async () => {
  state.mockResolvedValue({ ranking: null, state: { kind: 'NO_IMPORT' } });
  expect(await fftSheetFor('me')).toBeNull();
});
