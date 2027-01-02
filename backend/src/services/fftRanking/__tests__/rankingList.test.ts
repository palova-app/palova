import { prismaMock } from '../../../__mocks__/prisma';
import { listFftRanking } from '../rankingList';
import { READABLE_IMPORT } from '../fftRanking.service';

const entry = (over: object = {}) => ({ rank: 7982, lastName: 'MARTIN', firstName: 'Paul', nameKey: 'martin|paul', league: 'OCCITANIE', evolution: '+31', tournaments: 30, points: 1220, ...over });
const nov = { id: 'nov', month: '2026-11' }, oct = { id: 'oct', month: '2026-10' };

function mock(rows: object[], history: object[] = [], imports: object[] = [nov, oct], total = rows.length) {
  prismaMock.fftRankingImport.findMany.mockResolvedValue(imports as any);
  prismaMock.fftRankingEntry.count.mockResolvedValue(total);
  (prismaMock.fftRankingEntry.findMany as jest.Mock).mockImplementation(async (a: any) => (
    a.distinct ? [{ league: 'OCCITANIE' }, { league: 'BRETAGNE' }] : a.take ? rows : history));
}
const listCall = () => (prismaMock.fftRankingEntry.findMany as jest.Mock).mock.calls.map((c) => c[0]).find((a) => a.take);

describe('listFftRanking', () => {
  it('rend le dernier mois, la courbe, et rien de plus que ce que montre l’écran', async () => {
    mock([entry()], [
      { importId: 'nov', nameKey: 'martin|paul', league: 'OCCITANIE', rank: 7982 },
      { importId: 'oct', nameKey: 'martin|paul', league: 'OCCITANIE', rank: 8013 },
      { importId: 'oct', nameKey: 'martin|paul', league: 'BRETAGNE', rank: 3 },
    ]);
    const res = await listFftRanking({});
    expect(res).toMatchObject({ month: '2026-11', months: ['2026-11', '2026-10'], leagues: ['BRETAGNE', 'OCCITANIE'], total: 1, page: 1 });
    expect(res.rows).toEqual([{
      rank: 7982, lastName: 'MARTIN', firstName: 'Paul', league: 'OCCITANIE', evolution: '+31', tournaments: 30, points: 1220,
      history: [{ month: '2026-10', rank: 8013 }, { month: '2026-11', rank: 7982 }],
    }]);
  });
  it('ne lit que les classements justes, et ne montre pas 0 point', async () => {
    mock([entry({ points: 0 })]);
    expect((await listFftRanking({})).rows[0].points).toBeNull();
    expect((prismaMock.fftRankingImport.findMany as jest.Mock).mock.calls[0][0].where).toMatchObject(READABLE_IMPORT);
  });
  it('ne trace pas de courbe entre deux homonymes', async () => {
    const h = { importId: 'nov', nameKey: 'martin|paul', league: 'OCCITANIE' };
    mock([entry()], [{ ...h, rank: 1 }, { ...h, rank: 900 }]);
    expect((await listFftRanking({})).rows[0].history).toEqual([]);
  });
  it('cherche chaque mot, sans accent, dans la ligue et le mois demandés', async () => {
    mock([entry()]);
    await listFftRanking({ sex: 'FEMALE', month: '2026-10', league: 'BRETAGNE', q: '  Zoé  Le-Goff ' });
    expect(listCall().where).toEqual({ importId: 'oct', league: 'BRETAGNE', AND: ['zoe', 'le', 'goff'].map((w) => ({ nameKey: { contains: w } })) });
  });
  it('une page trop loin ramène à la dernière', async () => {
    mock([entry()], [], [nov], 120);
    expect((await listFftRanking({ page: '99' })).page).toBe(3);
    expect(listCall().skip).toBe(100);
  });
  it('aucun classement chargé : liste vide, pas d’erreur', async () => {
    mock([], [], []);
    expect(await listFftRanking({})).toMatchObject({ month: null, total: 0, rows: [] });
  });
  it.each([{ sex: 'X' }, { month: '2026-1' }, { page: '0' }, { page: 'abc' }])('refuse %j', async (q) => {
    await expect(listFftRanking(q)).rejects.toThrow('VALIDATION_ERROR');
  });
});
