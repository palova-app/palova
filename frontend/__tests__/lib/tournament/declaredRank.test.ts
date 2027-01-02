import { bothSides, clubPlace, goalSentence, monthsBetween, parseRank, rankChange, season } from '../../../lib/tournament/declaredRank';

it('liste les mois en passant l’année', () => {
  expect(monthsBetween('2026-11', '2027-02')).toEqual(['2027-02', '2027-01', '2026-12', '2026-11']);
});
it('lit un rang recopié, refuse le reste', () => {
  expect(['7982', '7 982', '7 982e', '7.982', '1er'].map(parseRank)).toEqual([7982, 7982, 7982, 7982, 1]);
  expect(['', '0', 'abc', '-5', '12a'].map(parseRank)).toEqual([null, null, null, null, null]);
});
const r = (month: string, rank: number) => ({ month, rank });
const p = (day: string, level: number) => ({ playedAt: `${day}T10:00:00.000Z`, level });
it('les deux courbes montent quand on progresse, sur les mêmes mois', () => {
  const s = season([r('2026-11', 100), r('2027-01', 50)], [p('2026-11-01', 4), p('2026-12-31', 5), p('2020-01-01', 1)], new Date('2027-01-01T00:00:00Z'));
  expect(s.rank.map((q) => [q.x, q.y])).toEqual([[0, 1], [1, 0]]);
  // Le match de 2020 est hors des douze mois.
  expect(s.level.map((q) => q.y)).toEqual([1, 0]);
  expect(s.level[1].x).toBeGreaterThan(0.95);
  expect(season([], [], new Date())).toEqual({ rank: [], level: [] });
});
it('lit le niveau et le rang ensemble', () => {
  const up = [p('2026-10-10', 4), p('2026-12-10', 4.4)], down = [p('2026-10-10', 4.4), p('2026-12-10', 4)];
  const better = [r('2026-11', 100), r('2026-12', 90)], worse = [r('2026-11', 90), r('2026-12', 100)];
  expect(bothSides(better, up)).toMatch(/des deux côtés/);
  expect(bothSides(worse, up)).toMatch(/pas encore suivi/);
  expect(bothSides(better, down)).toMatch(/niveau a baissé/);
  expect(bothSides(worse, down)).toMatch(/reculent/);
  expect(bothSides(better, [p('2026-12-10', 4)])).toBeNull();
  expect(bothSides([r('2026-12', 90)], up)).toBeNull();
});
it('dit ma place au club, ou ce qui manque', () => {
  const me = { optedIn: true, ranked: false, rank: null, matchesToGo: 0 } as unknown as Parameters<typeof clubPlace>[0];
  expect(clubPlace({ ...me, ranked: true, rank: 1 }, 11)).toBe('1er sur 11 au classement du club');
  expect(clubPlace({ ...me, optedIn: false }, 11)).toMatch(/^Entrer/);
  expect(clubPlace({ ...me, matchesToGo: 1 }, 11)).toBe('Encore 1 match pour être classé au club');
  expect(clubPlace(me, 11)).toMatch(/^Voir/);
});
it('gagner des places, c’est un rang plus petit', () => {
  expect(rankChange(8013, 7982)).toEqual({ text: '▲ 31 places gagnées', trend: 'up' });
  expect(rankChange(10, 11)).toEqual({ text: '▼ 1 place perdue', trend: 'down' });
  expect(goalSentence(50, 100)).toMatch(/atteint/);
  expect(goalSentence(150, 100)).toBe('Encore 50 places à gagner.');
});
