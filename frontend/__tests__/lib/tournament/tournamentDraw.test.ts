import {
  roundLabel,
  groupByRound,
  matchNumber,
  formatSets,
  slotSourceLabel,
  playableMatches,
  progressLabel,
  bracketExplanation,
  drawErrorLabel,
  bracketTrees,
  existingMatches,
  placesLabel,
  readyQueue,
  formatRest,
} from '../../../lib/tournament/tournamentDraw';
import type { DrawMatch } from '../../../lib/api';

const match = (overrides: Partial<DrawMatch> = {}): DrawMatch => ({
  id: 'm1',
  round: 1,
  position: 1,
  label: 'Tour 1',
  bracketFrom: 1,
  bracketTo: 8,
  teamA: null,
  teamB: null,
  teamABye: false,
  teamBBye: false,
  sets: null,
  winner: null,
  forfeitTeam: null,
  walkover: false,
  winnerRank: null,
  loserRank: null,
  playedAt: null,
  startedAt: null,
  courtLabel: null,
  winnerToMatchId: null,
  winnerToSlot: null,
  loserToMatchId: null,
  loserToSlot: null,
  ...overrides,
});

const team = (regId: string) => ({ regId, seed: 1, players: ['A B', 'C D'] as [string, string] });

describe('roundLabel', () => {
  it('nomme les tours, le dernier portant toutes les finales de classement', () => {
    expect(roundLabel(1, 4)).toBe('Tour 1');
    expect(roundLabel(3, 4)).toBe('Tour 3');
    expect(roundLabel(4, 4)).toBe('Finales');
  });
});

describe('groupByRound / matchNumber', () => {
  const ms = [
    match({ id: 'a', round: 2, position: 1 }),
    match({ id: 'b', round: 1, position: 2 }),
    match({ id: 'c', round: 1, position: 1 }),
  ];

  it('groupe par tour croissant, positions triées', () => {
    const groups = groupByRound(ms);
    expect(groups.map((g) => g.round)).toEqual([1, 2]);
    expect(groups[0].matches.map((m) => m.id)).toEqual(['c', 'b']);
  });

  it('numérote les matchs dans l’ordre (tour, position)', () => {
    expect(matchNumber(ms.find((m) => m.id === 'c')!, ms)).toBe(1);
    expect(matchNumber(ms.find((m) => m.id === 'b')!, ms)).toBe(2);
    expect(matchNumber(ms.find((m) => m.id === 'a')!, ms)).toBe(3);
  });
});

describe('formatSets', () => {
  it('joint les manches, vide sans manches', () => {
    expect(formatSets([[6, 3], [4, 6], [10, 7]])).toBe('6-3 · 4-6 · 10-7');
    expect(formatSets(null)).toBe('');
  });
});

describe('slotSourceLabel', () => {
  it('désigne la provenance d’un slot vide (vainqueur/perdant du match amont)', () => {
    const upstream1 = match({ id: 'u1', round: 1, position: 1, winnerToMatchId: 'd', winnerToSlot: 1, loserToMatchId: 'x' });
    const upstream2 = match({ id: 'u2', round: 1, position: 2, winnerToMatchId: 'x', loserToMatchId: 'd', loserToSlot: 2 });
    const dest = match({ id: 'd', round: 2, position: 1 });
    const all = [upstream1, upstream2, dest];
    expect(slotSourceLabel(dest, 1, all)).toBe('Vainqueur M1');
    expect(slotSourceLabel(dest, 2, all)).toBe('Perdant M2');
  });

  it('« Exempt » sur un slot bye, vide quand la source est inconnue', () => {
    const bye = match({ id: 'b1', teamBBye: true });
    expect(slotSourceLabel(bye, 2, [bye])).toBe('Exempt');
    const orphan = match({ id: 'o1', round: 2 });
    expect(slotSourceLabel(orphan, 1, [orphan])).toBe('');
  });
});

describe('playableMatches / progressLabel', () => {
  it('un match est jouable avec 2 équipes réelles et sans vainqueur ; l’avancement ignore les exemptions', () => {
    const playable = match({ id: 'p', teamA: team('r1'), teamB: team('r2') });
    const walkover = match({ id: 'w', teamA: team('r3'), teamBBye: true, winner: 1, walkover: true });
    const scored = match({ id: 's', teamA: team('r4'), teamB: team('r5'), winner: 2, sets: [[6, 3]] });
    const pendingUpstream = match({ id: 'q', round: 2 });
    const all = [playable, walkover, scored, pendingUpstream];
    expect(playableMatches(all).map((m) => m.id)).toEqual(['p']);
    expect(progressLabel(all)).toBe('1/3 matchs joués');
  });
});

describe('readyQueue / formatRest', () => {
  const now = new Date('2026-09-23T12:00:00Z');
  const ago = (min: number) => new Date(now.getTime() - min * 60_000).toISOString();
  const played = (id: string, a: string, b: string, min: number, round = 1) =>
    match({ id, round, position: Number(id.replace(/\D/g, '')) || 1, teamA: team(a), teamB: team(b), winner: 1, sets: [[6, 3]], playedAt: ago(min) });

  it('mesure le repos de chaque paire depuis la fin de son dernier match joué', () => {
    const all = [
      played('m1', 'r1', 'r2', 50),
      played('m2', 'r3', 'r4', 10),
      match({ id: 'm5', round: 2, position: 1, teamA: team('r1'), teamB: team('r3') }),
    ];
    const [e] = readyQueue(all, 30, now);
    expect(e.rest).toEqual([50, 10]);
    expect(e.tooEarly).toBe(true);
  });

  it('une exemption ne compte pas comme un match joué', () => {
    const all = [
      match({ id: 'w', teamA: team('r1'), teamBBye: true, winner: 1, walkover: true, playedAt: ago(1) }),
      match({ id: 'm2', round: 2, teamA: team('r1'), teamB: team('r2') }),
    ];
    expect(readyQueue(all, 30, now)[0].rest).toEqual([null, null]);
    expect(readyQueue(all, 30, now)[0].tooEarly).toBe(false);
  });

  it('trie : repos respecté d’abord, puis tour, puis la paire la moins reposée, et écarte les matchs lancés', () => {
    const all = [
      played('m1', 'a', 'b', 90),
      played('m2', 'c', 'd', 40),
      played('m3', 'e', 'f', 5),
      played('m4', 'g', 'h', 120),
      match({ id: 'x1', round: 2, position: 1, teamA: team('a'), teamB: team('c') }), // repos mini 40
      match({ id: 'x2', round: 2, position: 2, teamA: team('b'), teamB: team('g') }), // repos mini 90
      match({ id: 'x3', round: 2, position: 3, teamA: team('e'), teamB: team('h') }), // 5 → trop tôt
      match({ id: 'x4', round: 2, position: 4, teamA: team('d'), teamB: team('f'), startedAt: ago(2) }),
      match({ id: 'r1', round: 1, position: 9, teamA: team('y'), teamB: team('z') }), // jamais joué
    ];
    expect(readyQueue(all, 30, now).map((e) => e.match.id)).toEqual(['r1', 'x2', 'x1', 'x3']);
  });

  it('écrit une durée lisible', () => {
    expect(formatRest(45)).toBe('45 min');
    expect(formatRest(65)).toBe('1 h 05');
  });
});

describe('bracketExplanation', () => {
  it('explique le tableau généré selon l’effectif', () => {
    expect(bracketExplanation(12, 16, 4, 4)).toBe(
      '12 binômes → tableau de 16 : les têtes de série 1 à 4 sont exemptées et entrent directement au tour suivant.'
    );
    expect(bracketExplanation(16, 16, 0, 4)).toBe(
      '16 binômes → tableau complet de 16 : tout le monde joue le tour 1.'
    );
    expect(bracketExplanation(5, 8, 3, 3)).toBe(
      '5 binômes → tableau de 8 : les têtes de série 1 à 3 sont exemptées et entrent directement au tour suivant.'
    );
  });
});

describe('drawErrorLabel', () => {
  it('mappe les codes du moteur en français, laisse passer un message inconnu', () => {
    expect(drawErrorLabel(new Error('DRAW_STALE'))).toBe(
      'Les inscriptions ont changé depuis la composition — recomposez le tableau.'
    );
    expect(drawErrorLabel(new Error('DOWNSTREAM_SCORED'))).toContain('déjà scorés');
    expect(drawErrorLabel(new Error('QUELQUE_CHOSE'))).toBe('QUELQUE_CHOSE');
  });
});

// Tableau Monrad complet à 8 binômes (topologie réelle de backend/tournamentDraw/bracket.ts) :
// tour1 = 4 matchs, tour2 = 2 bandes de 2 (places 1-4 haut, 5-8 bas via repêchage des perdants),
// tour final = 4 bandes d'1 match (Finale, Places3-4, Places5-6, Places7-8).
const r1m1 = match({ id: 'r1m1', round: 1, position: 1, bracketFrom: 1, bracketTo: 8, winnerToMatchId: 'mA', winnerToSlot: 1, loserToMatchId: 'mC', loserToSlot: 1 });
const r1m2 = match({ id: 'r1m2', round: 1, position: 2, bracketFrom: 1, bracketTo: 8, winnerToMatchId: 'mA', winnerToSlot: 2, loserToMatchId: 'mC', loserToSlot: 2 });
const r1m3 = match({ id: 'r1m3', round: 1, position: 3, bracketFrom: 1, bracketTo: 8, winnerToMatchId: 'mB', winnerToSlot: 1, loserToMatchId: 'mD', loserToSlot: 1 });
const r1m4 = match({ id: 'r1m4', round: 1, position: 4, bracketFrom: 1, bracketTo: 8, winnerToMatchId: 'mB', winnerToSlot: 2, loserToMatchId: 'mD', loserToSlot: 2 });
const mA = match({ id: 'mA', round: 2, position: 1, bracketFrom: 1, bracketTo: 4, winnerToMatchId: 'fin', winnerToSlot: 1, loserToMatchId: 'p34', loserToSlot: 1 });
const mB = match({ id: 'mB', round: 2, position: 2, bracketFrom: 1, bracketTo: 4, winnerToMatchId: 'fin', winnerToSlot: 2, loserToMatchId: 'p34', loserToSlot: 2 });
const mC = match({ id: 'mC', round: 2, position: 3, bracketFrom: 5, bracketTo: 8, winnerToMatchId: 'p56', winnerToSlot: 1, loserToMatchId: 'p78', loserToSlot: 1 });
const mD = match({ id: 'mD', round: 2, position: 4, bracketFrom: 5, bracketTo: 8, winnerToMatchId: 'p56', winnerToSlot: 2, loserToMatchId: 'p78', loserToSlot: 2 });
const fin = match({ id: 'fin', round: 3, position: 1, bracketFrom: 1, bracketTo: 2, label: 'Finale' });
const p34 = match({ id: 'p34', round: 3, position: 2, bracketFrom: 3, bracketTo: 4, label: 'Places 3-4' });
const p56 = match({ id: 'p56', round: 3, position: 3, bracketFrom: 5, bracketTo: 6, label: 'Places 5-6' });
const p78 = match({ id: 'p78', round: 3, position: 4, bracketFrom: 7, bracketTo: 8, label: 'Places 7-8' });
const bracket8 = [r1m1, r1m2, r1m3, r1m4, mA, mB, mC, mD, fin, p34, p56, p78];


describe('placesLabel', () => {
  it('sépare les deux places par un point médian, sans se répéter sur une place seule', () => {
    expect(placesLabel([3, 4])).toBe('3 · 4');
    expect(placesLabel([9, 9])).toBe('9');
  });
});

describe('bracketTrees', () => {
  it('partitionne le tableau en arbres binaires PARFAITS, sans perte', () => {
    const trees = bracketTrees(bracket8);
    expect(trees.flatMap((t) => t.rounds.flat())).toHaveLength(bracket8.length);
    for (const t of trees) {
      const counts = t.rounds.map((r) => r.length);
      expect(counts).toEqual(counts.map((_, i) => counts[0] / 2 ** i));
      expect(counts[counts.length - 1]).toBe(1);
    }
  });

  it('le 1er bloc est le tableau principal : tout le monde y entre, il mène à la finale', () => {
    const [main] = bracketTrees(bracket8);
    expect(main.label).toBe('Tableau principal');
    expect(main.from).toBe(1);
    expect(main.rounds.map((r) => r.length)).toEqual([4, 2, 1]);
    expect(main.rounds[0].map((m) => m.id)).toEqual(['r1m1', 'r1m2', 'r1m3', 'r1m4']);
    expect(main.rounds[2][0].id).toBe('fin');
  });

  it('les blocs de classement suivent, dans l’ordre des places en jeu', () => {
    expect(bracketTrees(bracket8).map((t) => t.label)).toEqual([
      'Tableau principal', 'Places 3 à 4', 'Places 5 à 8', 'Places 7 à 8',
    ]);
  });

  it('chaque match n’appartient qu’à UN arbre', () => {
    const ids = bracketTrees(bracket8).flatMap((t) => t.rounds.flat().map((m) => m.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('tableau vide : aucun arbre', () => {
    expect(bracketTrees([])).toEqual([]);
  });

  it('écarte les places que personne ne peut atteindre', () => {
    // ⚠️ 6 binômes dans un tableau de 8 : les places 7 et 8 n'existent pas, et leur bloc
    // s'affichait vide — un joueur qui a compté six paires lisait une page qui en annonce huit.
    const trees = bracketTrees(bracket8, 6);
    expect(trees.map((t) => t.label)).toEqual([
      'Tableau principal', 'Places 3 à 4', 'Places 5 à 8',
    ]);
  });

  it('garde un bloc légitime même quand il est ENCORE vide', () => {
    // ⚠️ Le critère est la PLACE, jamais « aucune équipe dedans » : à 8 binômes, le bloc des
    // places 7-8 est vide tant que le tour 2 n'est pas joué — le masquer ferait disparaître la
    // forme du tournoi au moment précis où on la découvre.
    expect(bracketTrees(bracket8, 8).map((t) => t.label)).toContain('Places 7 à 8');
    // Sans effectif, rien ne change : c'est le comportement des appelants qui n'en ont pas.
    expect(bracketTrees(bracket8).map((t) => t.label))
      .toEqual(bracketTrees(bracket8, 0).map((t) => t.label));
  });

  it('renomme « Tableau principal » le premier bloc RESTANT', () => {
    // Le renommage doit suivre le filtre, sinon un effectif filtrant le 1er bloc laisserait la
    // page sans tableau principal.
    const trees = bracketTrees(bracket8, 4);
    expect(trees[0].label).toBe('Tableau principal');
    expect(trees.every((t) => t.from <= 4)).toBe(true);
  });
});


describe('existingMatches', () => {
  it('écarte les matchs qui décident d’une place au-delà de l’effectif (6 paires dans un tableau de 8)', () => {
    const ids = existingMatches(bracket8, 6).map((m) => m.id);
    expect(ids).not.toContain('p78');
    expect(ids).toContain('p56');
    expect(ids).toContain('fin');
  });

  it('garde tout quand l’effectif remplit le tableau, ou n’est pas connu', () => {
    expect(existingMatches(bracket8, 8)).toHaveLength(bracket8.length);
    expect(existingMatches(bracket8)).toHaveLength(bracket8.length);
  });
});
