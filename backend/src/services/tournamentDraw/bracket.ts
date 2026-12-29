import type { EngineMatch, SlotRef } from './types';

/**
 * Structure du tableau Monrad routé complet : une seule fonction récursive engendre
 * l'arbre entier pour toute puissance de 2 — pas de grilles câblées par taille.
 * Un groupe de taille m dispute les places [offset+1 .. offset+m] : ses m/2 matchs
 * routent les vainqueurs vers le sous-groupe haut et les perdants vers le sous-groupe
 * bas, récursivement jusqu'aux matchs terminaux (groupes de 2) qui portent les rangs.
 */

/** Taille du tableau pour un effectif 4..50 : la puissance de 2 supérieure. */
export function bracketSize(n: number): number {
  if (!Number.isInteger(n) || n < 4 || n > 50) throw new Error('DRAW_SIZE_INVALID');
  let s = 4;
  while (s < n) s *= 2;
  return s;
}

export function buildBracket(size: number): EngineMatch[] {
  const rounds = Math.log2(size);
  const matches: EngineMatch[] = [];
  const posCounter: number[] = Array(rounds + 1).fill(0);

  /** Construit un groupe, retourne ses slots d'entrée (dans l'ordre bracket). */
  const build = (groupSize: number, rankOffset: number, round: number): SlotRef[] => {
    const half = groupSize / 2;
    const ms: EngineMatch[] = [];
    for (let i = 0; i < half; i++) {
      const position = ++posCounter[round];
      const m: EngineMatch = {
        key: `r${round}-p${position}`,
        round,
        position,
        label: '',
        bracketFrom: rankOffset + 1,
        bracketTo: rankOffset + groupSize,
        winnerTo: null,
        loserTo: null,
        winnerRank: null,
        loserRank: null,
        slots: [null, null],
        sets: null,
        winner: null,
        forfeitTeam: null,
      };
      ms.push(m);
      matches.push(m);
    }
    if (groupSize === 2) {
      ms[0].winnerRank = rankOffset + 1;
      ms[0].loserRank = rankOffset + 2;
    } else {
      // DFS « vainqueurs avant perdants » : les positions de chaque tour sortent
      // triées par bande de places (tour 3 d'un 16 : pos 1-2 = places 1-4, …).
      const winners = build(half, rankOffset, round + 1);
      const losers = build(half, rankOffset + half, round + 1);
      for (let i = 0; i < half; i++) {
        ms[i].winnerTo = winners[i];
        ms[i].loserTo = losers[i];
      }
    }
    return ms.flatMap((m): SlotRef[] => [
      { key: m.key, slot: 1 },
      { key: m.key, slot: 2 },
    ]);
  };

  build(size, 0, 1);

  for (const m of matches) {
    if (m.winnerRank === 1) m.label = 'Finale';
    else if (m.winnerRank != null) m.label = `Places ${m.winnerRank}-${m.loserRank}`;
    else if (m.round === 1) m.label = 'Tour 1';
    else m.label = `Places ${m.bracketFrom}-${m.bracketTo}`;
  }
  return matches;
}

/**
 * Ordre standard des numéros de seed par slot du tour 1 (TS1 en haut, TS2 dans la
 * moitié opposée, TS3-4 dans les quarts restants…). Chaque paire adjacente somme à
 * S+1 → les byes (seeds fictifs S, S−1, …) font toujours face aux premières TS.
 */
export function seedOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

/** Clôture transitive aval d'un match via winnerTo/loserTo (garde DOWNSTREAM_SCORED). */
export function downstreamKeys(matches: EngineMatch[], key: string): Set<string> {
  const index = new Map(matches.map((m) => [m.key, m]));
  const out = new Set<string>();
  const stack = [key];
  while (stack.length > 0) {
    const m = index.get(stack.pop()!);
    if (!m) continue;
    for (const ref of [m.winnerTo, m.loserTo]) {
      if (ref && !out.has(ref.key)) {
        out.add(ref.key);
        stack.push(ref.key);
      }
    }
  }
  return out;
}
