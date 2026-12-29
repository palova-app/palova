import { bracketSize, buildBracket, seedOrder, downstreamKeys } from '../bracket';
import type { EngineMatch } from '../types';

describe('bracketSize', () => {
  it('arrondit à la puissance de 2 supérieure', () => {
    expect(bracketSize(4)).toBe(4);
    expect(bracketSize(5)).toBe(8);
    expect(bracketSize(8)).toBe(8);
    expect(bracketSize(9)).toBe(16);
    expect(bracketSize(12)).toBe(16);
    expect(bracketSize(16)).toBe(16);
    expect(bracketSize(17)).toBe(32);
    expect(bracketSize(33)).toBe(64);
    expect(bracketSize(50)).toBe(64);
  });

  it('refuse un effectif hors 4..50', () => {
    expect(() => bracketSize(3)).toThrow('DRAW_SIZE_INVALID');
    expect(() => bracketSize(51)).toThrow('DRAW_SIZE_INVALID');
  });
});

describe('buildBracket', () => {
  const byRound = (matches: EngineMatch[]) => {
    const map = new Map<number, EngineMatch[]>();
    for (const m of matches) {
      if (!map.has(m.round)) map.set(m.round, []);
      map.get(m.round)!.push(m);
    }
    return map;
  };

  it('génère (S/2)·log2(S) matchs, S/2 par tour', () => {
    for (const S of [4, 8, 16, 32, 64]) {
      const matches = buildBracket(S);
      const R = Math.log2(S);
      expect(matches).toHaveLength((S / 2) * R);
      const rounds = byRound(matches);
      expect(rounds.size).toBe(R);
      for (const [, ms] of rounds) {
        expect(ms).toHaveLength(S / 2);
        expect(ms.map((m) => m.position).sort((a, b) => a - b)).toEqual(
          Array.from({ length: S / 2 }, (_, i) => i + 1)
        );
      }
    }
  });

  it('route chaque match non terminal (vainqueur ET perdant) vers le tour suivant', () => {
    const matches = buildBracket(16);
    const index = new Map(matches.map((m) => [m.key, m]));
    for (const m of matches) {
      if (m.round < 4) {
        expect(m.winnerTo).not.toBeNull();
        expect(m.loserTo).not.toBeNull();
        expect(m.winnerRank).toBeNull();
        expect(m.loserRank).toBeNull();
        expect(index.get(m.winnerTo!.key)!.round).toBe(m.round + 1);
        expect(index.get(m.loserTo!.key)!.round).toBe(m.round + 1);
      } else {
        expect(m.winnerTo).toBeNull();
        expect(m.loserTo).toBeNull();
      }
    }
  });

  it('donne aux matchs terminaux des rangs couvrant exactement 1..S', () => {
    for (const S of [4, 8, 16, 32]) {
      const matches = buildBracket(S);
      const R = Math.log2(S);
      const ranks = matches
        .filter((m) => m.round === R)
        .flatMap((m) => [m.winnerRank, m.loserRank]);
      expect([...ranks].sort((a, b) => a! - b!)).toEqual(
        Array.from({ length: S }, (_, i) => i + 1)
      );
    }
  });

  it('remplit chaque slot des tours ≥ 2 par exactement une source', () => {
    const matches = buildBracket(32);
    const inbound = new Map<string, number>();
    for (const m of matches) {
      for (const ref of [m.winnerTo, m.loserTo]) {
        if (ref) {
          const k = `${ref.key}#${ref.slot}`;
          inbound.set(k, (inbound.get(k) ?? 0) + 1);
        }
      }
    }
    for (const m of matches.filter((m) => m.round >= 2)) {
      expect(inbound.get(`${m.key}#1`)).toBe(1);
      expect(inbound.get(`${m.key}#2`)).toBe(1);
    }
  });

  it('trie les positions de chaque tour par bande de places', () => {
    const matches = buildBracket(16);
    const rounds = new Map<number, EngineMatch[]>();
    for (const m of matches) {
      if (!rounds.has(m.round)) rounds.set(m.round, []);
      rounds.get(m.round)!.push(m);
    }
    for (const [, ms] of rounds) {
      ms.sort((a, b) => a.position - b.position);
      for (let i = 1; i < ms.length; i++) {
        expect(ms[i].bracketFrom).toBeGreaterThanOrEqual(ms[i - 1].bracketFrom);
      }
    }
    // tour 3 d'un 16 : pos 1-2 = places 1-4, pos 3-4 = 5-8, pos 5-6 = 9-12, pos 7-8 = 13-16
    const r3 = rounds.get(3)!;
    expect(r3.find((m) => m.position === 1)!.bracketFrom).toBe(1);
    expect(r3.find((m) => m.position === 3)!.bracketFrom).toBe(5);
    expect(r3.find((m) => m.position === 8)!.bracketFrom).toBe(13);
  });

  it('étiquette la finale, les matchs de classement et le tour 1', () => {
    const matches = buildBracket(8);
    const finale = matches.find((m) => m.winnerRank === 1)!;
    expect(finale.label).toBe('Finale');
    expect(finale.round).toBe(3);
    expect(finale.loserRank).toBe(2);
    const places56 = matches.find((m) => m.winnerRank === 5)!;
    expect(places56.label).toBe('Places 5-6');
    for (const m of matches.filter((m) => m.round === 1)) {
      expect(m.label).toBe('Tour 1');
    }
  });
});

describe('seedOrder', () => {
  it('produit le placement standard (TS1 en haut, TS2 dans la moitié opposée)', () => {
    expect(seedOrder(2)).toEqual([1, 2]);
    expect(seedOrder(4)).toEqual([1, 4, 2, 3]);
    expect(seedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
  });

  it('fait sommer chaque paire du tour 1 à S+1 (chaque bye fera face à une TS)', () => {
    for (const S of [4, 8, 16, 32, 64]) {
      const order = seedOrder(S);
      for (let i = 0; i < S; i += 2) {
        expect(order[i] + order[i + 1]).toBe(S + 1);
      }
    }
  });

  it('répartit les 2^k premières TS dans 2^k sous-arbres distincts', () => {
    for (const S of [8, 16, 32]) {
      const order = seedOrder(S);
      for (let k = 1; 2 ** k <= S / 2; k++) {
        const parts = 2 ** k;
        const perPart = S / parts;
        const seen = new Set<number>();
        for (let seed = 1; seed <= parts; seed++) {
          const part = Math.floor(order.indexOf(seed) / perPart);
          seen.add(part);
        }
        expect(seen.size).toBe(parts);
      }
    }
  });
});

describe('downstreamKeys', () => {
  it('collecte la clôture transitive via winnerTo/loserTo', () => {
    const matches = buildBracket(4);
    // r1-p1 route vers la finale (r2-p1) et la petite finale (r2-p2)
    const down = downstreamKeys(matches, 'r1-p1');
    expect(down).toEqual(new Set(['r2-p1', 'r2-p2']));
    const downTerminal = downstreamKeys(matches, 'r2-p1');
    expect(downTerminal.size).toBe(0);
  });

  it('couvre tous les tours suivants depuis un match du tour 1 (S=16)', () => {
    const matches = buildBracket(16);
    const down = downstreamKeys(matches, 'r1-p1');
    // depuis un match du tour 1, on peut atteindre 1 match au tour 2 (W) + 1 (L),
    // puis leurs avals — jamais un match du tour 1
    for (const key of down) {
      const m = matches.find((x) => x.key === key)!;
      expect(m.round).toBeGreaterThan(1);
    }
    expect(down.size).toBeGreaterThanOrEqual(6);
  });
});
