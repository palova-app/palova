import { prismaMock } from '../../../__mocks__/prisma';
import { fftPoints } from '../../tournamentDraw/fftPoints';
import { padelResultsFor } from '../results';

const match = (over: object = {}) => ({ teamARegistrationId: 'r1', teamBRegistrationId: 'x', winner: 2, winnerRank: 1, loserRank: 2, ...over });
const reg = (matches: object[], over: object = {}) => ({
  id: 'r1', captainUserId: 'me', captain: { firstName: 'Moi', lastName: 'Même' }, partner: { firstName: 'Léa', lastName: 'Girard' },
  tournament: { id: 't1', name: 'P250 de Noël', startTime: new Date('2026-12-20T08:00:00Z'), category: 'P250', gender: 'MEN', drawConfig: { teamCount: 16 }, club: { name: 'Arena', slug: 'arena' }, matches, ...over },
});
const mock = (...r: object[]) => prismaMock.tournamentRegistration.findMany.mockResolvedValue(r as any);

it('place, partenaire et points du barème', async () => {
  mock(reg([match()]));
  expect(await padelResultsFor('me')).toEqual([{
    tournamentId: 't1', name: 'P250 de Noël', date: '2026-12-20T08:00:00.000Z', category: 'P250', club: { name: 'Arena', slug: 'arena' },
    partner: 'Léa Girard', place: 2, teams: 16, points: fftPoints('P250', 'MEN', 16, 2),
  }]);
});
it('gagnant côté B', async () => {
  mock(reg([match({ teamARegistrationId: 'x', teamBRegistrationId: 'r1' })]));
  expect((await padelResultsFor('me'))[0].place).toBe(1);
});
it('place pas encore connue : pas au palmarès', async () => {
  mock(reg([match({ teamARegistrationId: 'y' })]));
  expect(await padelResultsFor('me')).toEqual([]);
});
it('effectif inconnu : pas de points, du plus récent au plus ancien', async () => {
  mock(reg([match()], { id: 'vieux', startTime: new Date('2026-01-01'), drawConfig: null }), reg([match()]));
  const out = await padelResultsFor('me');
  expect(out.map((r) => r.tournamentId)).toEqual(['t1', 'vieux']);
  expect(out[1].points).toBeNull();
});
