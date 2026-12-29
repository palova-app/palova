import { buildBracket, downstreamKeys } from '../bracket';
import { composeSlots } from '../compose';
import {
  fillFirstRound,
  propagate,
  recomputeFlow,
  downstreamScored,
  ranking,
  isComplete,
} from '../flow';
import type { DrawMode, EngineMatch, SlotState } from '../types';

/** LCG déterministe pour les tests. */
const lcg = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

const isRealTeam = (s: SlotState): s is { team: number } =>
  s !== null && s !== 'BYE';

const byKey = (matches: EngineMatch[], key: string): EngineMatch =>
  matches.find((m) => m.key === key)!;

/** Monte un tableau composé et pré-propagé pour N équipes. */
const setup = (n: number, mode: DrawMode = 'SEEDED', seed = 42) => {
  const rng = lcg(seed);
  const comp = composeSlots(n, mode, rng);
  const matches = buildBracket(comp.size);
  fillFirstRound(matches, comp.slots);
  propagate(matches);
  return { matches, comp, rng };
};

/** Joue le tournoi jusqu'au bout en saisissant des vainqueurs au hasard. */
const playOut = (matches: EngineMatch[], rng: () => number) => {
  let guard = 0;
  while (!isComplete(matches)) {
    if (++guard > 1000) throw new Error('boucle infinie — le tableau ne converge pas');
    const playable = matches.filter(
      (m) => m.winner === null && isRealTeam(m.slots[0]) && isRealTeam(m.slots[1])
    );
    if (playable.length === 0) {
      throw new Error('bloqué — aucun match jouable alors que le tableau est incomplet');
    }
    const m = playable[Math.floor(rng() * playable.length)];
    m.winner = rng() < 0.5 ? 1 : 2;
    m.sets = [[6, 3]];
    recomputeFlow(matches);
  }
};

describe('fillFirstRound', () => {
  it('pose la composition dans les slots du tour 1', () => {
    const { matches } = setup(12);
    const r1 = matches.filter((m) => m.round === 1);
    const filled = r1.flatMap((m) => m.slots);
    expect(filled.filter((s) => s === 'BYE')).toHaveLength(4);
    const teams = filled.filter(isRealTeam).map((s) => s.team);
    expect([...teams].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 12 }, (_, i) => i + 1)
    );
  });
});

describe('propagate — walkovers et fantômes', () => {
  it('fait entrer les TS exemptées directement au tour 2 (12 binômes → quarts)', () => {
    const { matches } = setup(12);
    // les 4 matchs du tour 1 contre un bye sont résolus sans score
    const walkovers = matches.filter(
      (m) => m.round === 1 && (m.slots[0] === 'BYE' || m.slots[1] === 'BYE')
    );
    expect(walkovers).toHaveLength(4);
    for (const m of walkovers) {
      expect(m.winner).not.toBeNull();
      expect(m.sets).toBeNull();
      const winnerSlot = m.slots[m.winner! - 1];
      expect(isRealTeam(winnerSlot)).toBe(true);
      expect((winnerSlot as { team: number }).team).toBeLessThanOrEqual(4);
    }
    // le tour 2 « winners » contient les 4 TS
    const r2Teams = matches
      .filter((m) => m.round === 2 && m.bracketFrom === 1)
      .flatMap((m) => m.slots)
      .filter(isRealTeam)
      .map((s) => s.team);
    for (const ts of [1, 2, 3, 4]) expect(r2Teams).toContain(ts);
  });

  it('résout les matchs fantômes (BYE vs BYE) en cascade sans intervention', () => {
    const { matches } = setup(9);
    // N=9 → S=16, 7 byes : le bas du tableau se résout tout seul
    const ghosts = matches.filter((m) => m.slots[0] === 'BYE' && m.slots[1] === 'BYE');
    expect(ghosts.length).toBeGreaterThan(0);
    for (const g of ghosts) expect(g.winner).not.toBeNull();
  });

  it('un walkover terminal attribue son rang à l’équipe réelle', () => {
    const { matches, rng } = setup(9);
    playOut(matches, rng);
    // l'unique perdant réel du tour 1 finit exactement 9e (trace canonique N=9)
    const ranks = ranking(matches);
    expect(ranks.find((r) => r.rank === 9)).toBeDefined();
    expect(ranks.every((r) => r.rank <= 9)).toBe(true);
  });
});

describe('invariant central — classement 1..N pour tout effectif', () => {
  it('N∈[4,50] × {SEEDED, RANDOM} × 3 graines : classement = permutation exacte de 1..N', () => {
    for (let n = 4; n <= 50; n++) {
      for (const mode of ['SEEDED', 'RANDOM'] as DrawMode[]) {
        for (const seed of [1, 2, 3]) {
          const rng = lcg(seed * 1000 + n);
          const comp = composeSlots(n, mode, rng);
          const matches = buildBracket(comp.size);
          fillFirstRound(matches, comp.slots);
          propagate(matches);
          playOut(matches, rng);
          const ranks = ranking(matches);
          const context = `N=${n} mode=${mode} graine=${seed}`;
          expect({ context, ranks: ranks.map((r) => r.rank) }).toEqual({
            context,
            ranks: Array.from({ length: n }, (_, i) => i + 1),
          });
          // chaque équipe classée une seule fois
          const teams = ranks.map((r) => r.team);
          expect(new Set(teams).size).toBe(n);
        }
      }
    }
  });

  it('chaque équipe réelle apparaît dans exactement log2(S) matchs', () => {
    for (const [n, expected] of [
      [8, 3],
      [12, 4],
      [16, 4],
      [24, 5],
      [50, 6],
    ] as const) {
      const rng = lcg(n);
      const comp = composeSlots(n, 'SEEDED', rng);
      const matches = buildBracket(comp.size);
      fillFirstRound(matches, comp.slots);
      propagate(matches);
      playOut(matches, rng);
      const counts = new Map<number, number>();
      for (const m of matches) {
        for (const s of m.slots) {
          if (isRealTeam(s)) counts.set(s.team, (counts.get(s.team) ?? 0) + 1);
        }
      }
      for (let t = 1; t <= n; t++) {
        expect(counts.get(t)).toBe(expected);
      }
    }
  });
});

describe('corrections et garde aval', () => {
  it('corriger des manches sans changer le vainqueur laisse l’aval intact', () => {
    const { matches, rng } = setup(4);
    playOut(matches, rng);
    const semi = byKey(matches, 'r1-p1');
    const finale = byKey(matches, 'r2-p1');
    const finaleWinnerBefore = finale.winner;
    semi.sets = [[7, 5], [6, 4]];
    recomputeFlow(matches);
    expect(finale.winner).toBe(finaleWinnerBefore);
    expect(isComplete(matches)).toBe(true);
  });

  it('downstreamScored détecte un résultat humain en aval', () => {
    const { matches, rng } = setup(4);
    playOut(matches, rng);
    expect(downstreamScored(matches, 'r1-p1')).toBe(true);
    expect(downstreamScored(matches, 'r2-p1')).toBe(false);
  });

  it('downstreamScored ignore les walkovers aval (pas des résultats humains)', () => {
    const { matches } = setup(12);
    // aucun score humain saisi : seuls les walkovers du tour 1 sont résolus
    for (const m of matches.filter((x) => x.round === 1)) {
      expect(downstreamScored(matches, m.key)).toBe(false);
    }
  });

  it('effacer un score et repropager rend l’état exact d’avant la saisie', () => {
    const { matches, rng } = setup(8);
    playOut(matches, rng);
    const snapshotBefore = JSON.stringify(matches);
    const target = byKey(matches, 'r3-p1'); // finale : aucun aval
    const saved = { sets: target.sets, winner: target.winner };
    target.sets = null;
    target.winner = null;
    recomputeFlow(matches);
    expect(isComplete(matches)).toBe(false);
    target.sets = saved.sets;
    target.winner = saved.winner;
    recomputeFlow(matches);
    expect(JSON.stringify(matches)).toBe(snapshotBefore);
  });

  it('abandonne un résultat humain dont les équipes ont disparu (filet de sûreté)', () => {
    const { matches, rng } = setup(4);
    playOut(matches, rng);
    const semi = byKey(matches, 'r1-p1');
    const finale = byKey(matches, 'r2-p1');
    expect(finale.winner).not.toBeNull();
    // on retire le vainqueur de la demie SANS purger l'aval (le service l'interdit,
    // le moteur doit quand même rester cohérent)
    semi.winner = null;
    semi.sets = null;
    recomputeFlow(matches);
    expect(finale.winner).toBeNull();
    expect(finale.sets).toBeNull();
  });
});

describe('isComplete', () => {
  it('faux tant qu’un match réel n’est pas scoré, vrai à la fin', () => {
    const { matches, rng } = setup(6);
    expect(isComplete(matches)).toBe(false);
    playOut(matches, rng);
    expect(isComplete(matches)).toBe(true);
  });
});

describe('cohérence downstreamKeys ↔ propagation', () => {
  it('un changement de vainqueur ne touche que des matchs de la clôture aval', () => {
    const { matches, rng } = setup(8, 'SEEDED', 7);
    playOut(matches, rng);
    const before = new Map(matches.map((m) => [m.key, JSON.stringify(m)]));
    const target = byKey(matches, 'r1-p1');
    const down = downstreamKeys(matches, 'r1-p1');
    // purge l'aval humain puis inverse le vainqueur (chemin service « resetDownstream »)
    for (const key of down) {
      const m = byKey(matches, key);
      m.sets = null;
      m.winner = null;
      m.forfeitTeam = null;
    }
    target.winner = target.winner === 1 ? 2 : 1;
    recomputeFlow(matches);
    for (const m of matches) {
      if (m.key !== target.key && !down.has(m.key)) {
        expect(JSON.stringify(m)).toBe(before.get(m.key));
      }
    }
  });
});
