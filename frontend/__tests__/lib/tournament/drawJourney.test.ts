import { journeyFor, teamKey, listTeams } from '@/lib/tournament/drawJourney';
import type { PublicDrawMatch } from '@/lib/api';

const team = (a: string, b: string, seed: number | null) => ({ players: [a, b] as [string, string], seed });

const base = {
  bracketFrom: 1, bracketTo: 8, teamABye: false, teamBBye: false,
  forfeitTeam: null, walkover: false, winnerRank: null, loserRank: null,
  startedAt: null, courtLabel: null,
  winnerToMatchId: null, winnerToSlot: null, loserToMatchId: null, loserToSlot: null,
};

const matches: PublicDrawMatch[] = [
  {
    ...base, id: 'm1', round: 1, position: 1, label: 'Tour 1',
    teamA: team('Martin', 'Bernard', 1), teamB: team('Garcia', 'Mora', 12),
    sets: [[9, 4]], winner: 1, winnerToMatchId: 'm3', winnerToSlot: 1,
  },
  {
    ...base, id: 'm2', round: 1, position: 2, label: 'Tour 1',
    teamA: team('Diaz', 'Lopez', 13), teamB: team('Roussel', 'Faure', 7),
    sets: null, winner: null, startedAt: '2026-07-29T12:00:00.000Z', courtLabel: 'Court 2',
    winnerToMatchId: 'm3', winnerToSlot: 2,
  },
  {
    ...base, id: 'm3', round: 2, position: 1, label: 'Places 1-4', bracketFrom: 1, bracketTo: 4,
    teamA: team('Martin', 'Bernard', 1), teamB: null, sets: null, winner: null,
  },
];

describe('teamKey', () => {
  it('identifie une paire par ses deux noms', () => {
    expect(teamKey(team('Martin', 'Bernard', 1))).toBe('Martin / Bernard');
    expect(teamKey(null)).toBeNull();
  });
});

describe('listTeams', () => {
  it('rend chaque paire une seule fois, triée par nom', () => {
    expect(listTeams(matches)).toEqual([
      { key: 'Diaz / Lopez', players: ['Diaz', 'Lopez'], seed: 13 },
      { key: 'Garcia / Mora', players: ['Garcia', 'Mora'], seed: 12 },
      { key: 'Martin / Bernard', players: ['Martin', 'Bernard'], seed: 1 },
      { key: 'Roussel / Faure', players: ['Roussel', 'Faure'], seed: 7 },
    ]);
  });
});

describe('journeyFor', () => {
  const steps = journeyFor('Martin / Bernard', matches);

  it('rend un jalon par match de la paire, dans l\'ordre des tours', () => {
    expect(steps.map((s) => s.matchId)).toEqual(['m1', 'm3']);
  });

  it('marque le match gagné avec son score et son adversaire', () => {
    expect(steps[0].state).toBe('DONE');
    expect(steps[0].won).toBe(true);
    expect(steps[0].score).toBe('9-4');
    expect(steps[0].opponent?.players).toEqual(['Garcia', 'Mora']);
  });

  it('rend l\'adversaire du prochain match comme non résolu quand il vient d\'un match en cours', () => {
    expect(steps[1].state).toBe('PENDING');
    expect(steps[1].opponent).toBeNull();
    expect(steps[1].pendingFrom?.matchId).toBe('m2');
    expect(steps[1].pendingFrom?.teams).toEqual([['Diaz', 'Lopez'], ['Roussel', 'Faure']]);
  });

  it('donne la bande de places encore en jeu', () => {
    expect(steps[1].bracketFrom).toBe(1);
    expect(steps[1].bracketTo).toBe(4);
  });

  it('rend une liste vide pour une paire inconnue', () => {
    expect(journeyFor('Personne / Nobody', matches)).toEqual([]);
  });
});
