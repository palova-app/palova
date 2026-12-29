import type { PublicDrawMatch, PublicTournamentDraw } from '../../../lib/api';
import { callQueue, courtName, destination, drawStats, lastName, newlyDecided, nextOnCourt, pairShort, pairsWall, slotCandidates, tvScenes, upsetOf, winnersSnapshot } from '../../../lib/tournament/tvScenes';

const base = (o: Partial<PublicDrawMatch>): PublicDrawMatch => ({
  id: 'x', round: 1, position: 1, label: 'Tour 1', bracketFrom: 1, bracketTo: 4,
  teamA: null, teamB: null, teamABye: false, teamBBye: false, sets: null, winner: null,
  forfeitTeam: null, walkover: false, winnerRank: null, loserRank: null, startedAt: null,
  courtLabel: null, winnerToMatchId: null, winnerToSlot: null, loserToMatchId: null, loserToSlot: null, ...o,
});
const A = { players: ['Jules Martin', 'Sarah Durand'] as [string, string], seed: 1 };
const B = { players: ['Léo Petit', 'Ana Roux'] as [string, string], seed: null };
const C = { players: ['Tom Blanc', 'Zoé Noir'] as [string, string], seed: 2 };
const D = { players: ['Max Vert', 'Lou Gris'] as [string, string], seed: null };

const m1 = base({ id: 'm1', teamA: A, teamB: B, winnerToMatchId: 'f', winnerToSlot: 1, loserToMatchId: 'p', loserToSlot: 1 });
const m2 = base({ id: 'm2', position: 2, teamA: C, teamB: D, winnerToMatchId: 'f', winnerToSlot: 2, loserToMatchId: 'p', loserToSlot: 2 });
const f = base({ id: 'f', round: 2, label: 'Finale', bracketFrom: 1, bracketTo: 2, winnerRank: 1, loserRank: 2 });
const p = base({ id: 'p', round: 2, position: 2, label: 'Places 3-4', bracketFrom: 3, bracketTo: 4, winnerRank: 3, loserRank: 4 });
const draw = (matches: PublicDrawMatch[], o: Partial<PublicTournamentDraw> = {}): PublicTournamentDraw => ({
  tournament: { id: 't', name: 'T', category: 'P100', gender: 'MEN', startTime: '', clubName: 'C', clubSlug: 'c', scoreFormat: 'B1', palette: 'BLEU' },
  drawStatus: 'RUNNING', size: 4, rounds: 2, teamCount: 4, matches, ranking: [], ...o,
});

it('noms courts', () => {
  expect(lastName('Jules Martin')).toBe('Martin');
  expect(pairShort(A)).toBe('Martin / Durand');
  expect(pairShort({ players: ['Noah Martin', 'Jade Martin'] })).toBe('Noah & Jade Martin');
});

it('une place vide nomme les deux paires qui peuvent y arriver, tant que l\'amont direct n\'est pas joué', () => {
  const all = [m1, m2, f, p];
  expect(slotCandidates(f, 1, all)).toEqual([A, B]);
  expect(slotCandidates(p, 2, all)).toEqual([C, D]);
  const played = { ...m1, winner: 1 as const };
  expect(slotCandidates(f, 1, [played, m2, f, p])).toBeNull();
});

it('un résultat ne se révèle qu\'entre deux lectures, jamais au premier chargement', () => {
  const snap = winnersSnapshot([m1, m2]);
  const after = [{ ...m1, winner: 1 as const, sets: [[6, 3], [6, 4]] }, m2];
  expect(newlyDecided(null, after)).toEqual([]);
  expect(newlyDecided(snap, after).map((m) => m.id)).toEqual(['m1']);
  expect(newlyDecided(snap, [{ ...m1, winner: 1 as const, walkover: true }, m2])).toEqual([]);
});

it('une surprise = une tête de série battue par moins bien classé', () => {
  expect(upsetOf({ ...m1, winner: 2 }, 4)?.gap).toBe(4);
  expect(upsetOf({ ...m1, winner: 1 }, 4)).toBeNull();
});

it('les chiffres ne comptent pas les points d\'un super tie-break comme des jeux', () => {
  const s = drawStats(draw([{ ...m1, winner: 2, sets: [[6, 4], [3, 6], [8, 10]] }, m2, f, p]));
  expect(s.sets).toBe(3);
  expect(s.games).toBe(19);
  expect(s.superTieBreaks).toBe(1);
  expect(s.upsets).toHaveLength(1);
  expect(s.tightest?.id).toBe('m1');
});

it('mur des binômes : têtes de série d\'abord', () => {
  expect(pairsWall([m1, m2, f, p]).map((t) => t.seed)).toEqual([1, 2, null, null]);
});

it('file d\'appel : jouable et pas lancé', () => {
  expect(callQueue([{ ...m1, startedAt: '2026-01-01' }, m2, f]).map((m) => m.id)).toEqual(['m2']);
});

it('un terrain annoncé passe devant, et se retrouve sous le match en cours du même terrain', () => {
  const announced = { ...m2, courtLabel: 'Terrain 3' };
  expect(callQueue([m1, announced]).map((m) => m.id)).toEqual(['m2', 'm1']);
  // « 3 » et « Terrain 3 » sont le même terrain ; un match sans annonce ne s'invite nulle part.
  expect(nextOnCourt([m1, announced], '3')?.id).toBe('m2');
  expect(nextOnCourt([m1, announced], '4')).toBeNull();
  expect(nextOnCourt([m1, m2], null)).toBeNull();
  expect(courtName(' 3 ')).toBe('Terrain 3');
  expect(courtName('Court central')).toBe('Court central');
});

it('destination d\'un résultat', () => {
  const all = [m1, m2, f, p];
  expect(destination(m1, 'winner', all)).toBe('M3 · places 1 à 2');
  expect(destination(f, 'winner', all)).toBe('remporte le tournoi');
  expect(destination(p, 'loser', all)).toBe('termine 4ᵉ');
});

it('scènes : binômes avant le 1er score, chiffres après, podium en tête une fois terminé', () => {
  expect(tvScenes(draw([m1, m2, f, p])).map((s) => s.key)).toEqual(['play', 'pairs', 'round-1', 'round-2']);
  const one = [{ ...m1, winner: 1 as const, sets: [[6, 1], [6, 1]] }, m2, f, p];
  expect(tvScenes(draw(one)).map((s) => s.key)).toEqual(['play', 'stats', 'round-1', 'round-2']);
  const done = draw(one, { drawStatus: 'COMPLETED', ranking: [{ rank: 1, players: A.players, points: null }, { rank: 2, players: B.players, points: null }] });
  expect(tvScenes(done)[0].key).toBe('podium');
});
