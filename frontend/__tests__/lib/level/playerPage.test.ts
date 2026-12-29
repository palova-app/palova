import { splitPairs, liveMatches, podiumOf, myTeamKey, LIVE_NOW_MAX } from '@/lib/level/playerPage';
import type { TournamentParticipant, MyTournamentDraw } from '@/lib/api';

const pair = (id: string, status: TournamentParticipant['status']): TournamentParticipant => ({
  id, status,
  captain: { firstName: 'A', lastName: id, avatarUrl: null },
  partner: { firstName: 'B', lastName: id, avatarUrl: null },
});

describe('splitPairs', () => {
  it('sépare confirmés et liste d’attente en gardant l’ordre du serveur', () => {
    const r = splitPairs([pair('1', 'CONFIRMED'), pair('2', 'WAITLISTED'), pair('3', 'CONFIRMED')]);
    expect(r.confirmed.map((p) => p.id)).toEqual(['1', '3']);
    expect(r.waitlist.map((p) => p.id)).toEqual(['2']);
  });
  it('écarte les annulés', () => {
    const r = splitPairs([pair('1', 'CANCELLED')]);
    expect(r.confirmed).toEqual([]);
    expect(r.waitlist).toEqual([]);
  });
});

const m = (id: string, startedAt: string | null, winner: 1 | 2 | null) => ({ id, startedAt, winner });

describe('liveMatches', () => {
  it('ne garde que les matchs lancés sans vainqueur, plafonnés', () => {
    const list = [m('a', '2026-09-22T10:00:00Z', null), m('b', null, null), m('c', '2026-09-22T09:00:00Z', 1)];
    expect(liveMatches(list).map((x) => x.id)).toEqual(['a']);
    const many = Array.from({ length: 9 }, (_, i) => m(String(i), '2026-09-22T10:00:00Z', null));
    expect(liveMatches(many)).toHaveLength(LIVE_NOW_MAX);
  });
});

describe('podiumOf', () => {
  const ranking = [1, 2, 3, 4].map((rank) => ({ rank }));
  it('rend les trois premiers seulement si le tournoi est TERMINÉ', () => {
    expect(podiumOf(ranking, 'COMPLETED').map((r) => r.rank)).toEqual([1, 2, 3]);
    expect(podiumOf(ranking, 'RUNNING')).toEqual([]);
  });
  it('rend moins de trois si le classement est court', () => {
    expect(podiumOf(ranking.slice(0, 2), 'COMPLETED')).toHaveLength(2);
  });
});

describe('myTeamKey', () => {
  it('rend la clé de surlignage de MA paire (route authentifiée), null sinon', () => {
    const me = { team: { players: ['Lucas Martin', 'Manon Thomas'], seed: 1 } } as MyTournamentDraw;
    expect(myTeamKey(me)).toBe('Lucas Martin / Manon Thomas');
    expect(myTeamKey(null)).toBeNull();
  });
});
