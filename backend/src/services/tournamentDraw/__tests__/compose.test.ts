import { seedTeams, seedCount, composeSlots, seedChoices, maxSeedCount } from '../compose';
import { seedOrder } from '../bracket';
import type { TeamInput } from '../types';

/** LCG déterministe pour les tests. */
const lcg = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

const team = (overrides: Partial<TeamInput> = {}): TeamInput => ({
  regId: `reg-${Math.floor(Math.random() * 1e9)}`,
  seedWeight: null,
  avgRating: 1500,
  createdAt: new Date('2026-07-01T10:00:00Z'),
  ...overrides,
});

describe('seedTeams', () => {
  it('trie par poids croissant (somme des rangs), puis rating moyen, puis ordre d’inscription', () => {
    const byWeight = team({ regId: 'a', seedWeight: 300 });
    const byWeightLow = team({ regId: 'b', seedWeight: 900 });
    const byRating = team({ regId: 'c', seedWeight: null, avgRating: 1800 });
    const byCreated = team({ regId: 'd', seedWeight: null, avgRating: 1500, createdAt: new Date('2026-07-01T09:00:00Z') });
    const last = team({ regId: 'e', seedWeight: null, avgRating: 1500, createdAt: new Date('2026-07-02T09:00:00Z') });
    const sorted = seedTeams([last, byCreated, byRating, byWeightLow, byWeight]);
    expect(sorted.map((t) => t.regId)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('ne mute pas le tableau d’entrée', () => {
    const input = [team({ regId: 'x', seedWeight: 1 }), team({ regId: 'y', seedWeight: 2 })];
    seedTeams(input);
    expect(input.map((t) => t.regId)).toEqual(['x', 'y']);
  });
});

describe('seedCount — « moitié des places du tour d\'entrée de la meilleure paire »', () => {
  // Guide de la compétition padel (FFT), Chapitre I : « Pour un tableau final => égal
  // à la moitié des places du tour auquel la paire ou l'équipe la mieux classée est
  // admise. À titre d'exemple : en demi-finales : 2 têtes de série ; en quarts de
  // finale : 4 têtes de série ; etc., et au maximum de la moitié de l'effectif du
  // tableau. »

  it('tableau plein : tout le monde entre au tour 1 (S places) → S/2 TS', () => {
    expect(seedCount(8, 0, 8)).toBe(4);
    expect(seedCount(16, 0, 16)).toBe(8);
    expect(seedCount(32, 0, 32)).toBe(16);
  });

  it('avec exempts : la meilleure paire entre au tour 2 (S/2 places) → S/4 TS', () => {
    expect(seedCount(16, 4, 12)).toBe(4); // exemple canonique : 12 paires
    expect(seedCount(32, 8, 24)).toBe(8); // TEE : 24 paires, les 8 TS entrent au tour 2
    expect(seedCount(64, 14, 50)).toBe(16);
  });

  it('jamais moins de TS que d\'exempts — les exempts reviennent aux mieux classées', () => {
    expect(seedCount(16, 6, 10)).toBe(6);
    expect(seedCount(16, 7, 9)).toBe(7);
    expect(seedCount(8, 3, 5)).toBe(3);
  });

  it('plancher de 2 têtes de série', () => {
    expect(seedCount(4, 0, 4)).toBe(2); // S/2 vaut déjà 2
  });

  it('ne dépasse jamais la moitié de l\'effectif du tableau, ni l\'effectif réel', () => {
    for (const size of [4, 8, 16, 32, 64]) {
      for (let n = Math.max(4, size / 2 + 1); n <= size; n++) {
        const k = seedCount(size, size - n, n);
        expect(k).toBeLessThanOrEqual(size / 2);
        expect(k).toBeLessThanOrEqual(n);
        expect(k).toBeGreaterThanOrEqual(2);
      }
    }
  });
});

describe('composeSlots — mode SEEDED (réglementaire)', () => {
  it('12 binômes → tableau de 16, les 4 byes font face aux TS 1-4 (exemple canonique)', () => {
    const c = composeSlots(12, 'SEEDED', lcg(42));
    expect(c.size).toBe(16);
    expect(c.byeCount).toBe(4);
    expect(c.seedCount).toBe(4);
    expect(c.slots).toHaveLength(16);
    const order = seedOrder(16);
    for (let i = 0; i < 16; i++) {
      if (order[i] > 12) {
        expect(c.slots[i]).toBe('BYE');
        // le partenaire de match (slot pair ↔ impair) est une TS de rang ≤ 4
        const partner = c.slots[i % 2 === 0 ? i + 1 : i - 1];
        expect(typeof partner).toBe('number');
        expect(partner as number).toBeLessThanOrEqual(4);
      }
    }
  });

  it('ancre TS1 et TS2, tire TS3-4 entre leurs deux ancres', () => {
    const order = seedOrder(16);
    const anchor = (v: number) => order.indexOf(v);
    for (const seed of [1, 7, 99]) {
      const c = composeSlots(12, 'SEEDED', lcg(seed));
      expect(c.slots[anchor(1)]).toBe(1);
      expect(c.slots[anchor(2)]).toBe(2);
      expect(new Set([c.slots[anchor(3)], c.slots[anchor(4)]])).toEqual(new Set([3, 4]));
    }
  });

  it('place chaque équipe exactement une fois', () => {
    const c = composeSlots(12, 'SEEDED', lcg(7));
    const teams = c.slots.filter((s): s is number => typeof s === 'number');
    expect([...teams].sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
  });

  it('est déterministe à graine RNG égale', () => {
    expect(composeSlots(13, 'SEEDED', lcg(5))).toEqual(composeSlots(13, 'SEEDED', lcg(5)));
  });

  it('ne fait jamais se rencontrer deux byes (effectifs 5..8)', () => {
    for (let n = 5; n <= 8; n++) {
      const c = composeSlots(n, 'SEEDED', lcg(n));
      for (let i = 0; i < c.slots.length; i += 2) {
        expect(c.slots[i] === 'BYE' && c.slots[i + 1] === 'BYE').toBe(false);
      }
    }
  });
});

describe('composeSlots — mode RANDOM (tirage intégral)', () => {
  it('garde les byes aux mêmes positions structurelles', () => {
    const seeded = composeSlots(10, 'SEEDED', lcg(1));
    const random = composeSlots(10, 'RANDOM', lcg(2));
    for (let i = 0; i < 16; i++) {
      expect(random.slots[i] === 'BYE').toBe(seeded.slots[i] === 'BYE');
    }
  });

  it('place chaque équipe exactement une fois, ordre non ancré', () => {
    const c = composeSlots(10, 'RANDOM', lcg(3));
    const teams = c.slots.filter((s): s is number => typeof s === 'number');
    expect([...teams].sort((a, b) => a - b)).toEqual(Array.from({ length: 10 }, (_, i) => i + 1));
  });

  it('est déterministe à graine RNG égale', () => {
    expect(composeSlots(9, 'RANDOM', lcg(11))).toEqual(composeSlots(9, 'RANDOM', lcg(11)));
  });
});

describe('composeSlots — nombre de tetes de serie protegees', () => {
  /** Rangs reellement poses a une ancre, dans l'ordre des slots du tour 1. */
  const placed = (c: ReturnType<typeof composeSlots>, k: number) =>
    c.slots.filter((s): s is number => typeof s === 'number' && s <= k);

  it('sans consigne, protege le nombre federal', () => {
    const c = composeSlots(12, 'SEEDED', lcg(1));
    expect(c.seedCount).toBe(seedCount(16, 4, 12));
  });

  it('protege exactement le nombre demande', () => {
    const c = composeSlots(16, 'SEEDED', lcg(2), 4);
    expect(c.seedCount).toBe(4);
    expect(placed(c, 4)).toHaveLength(4);
  });

  it('place chaque protegee a son ancre, quel que soit le nombre', () => {
    // Les TS 1 et 2 sont aux deux extremites du tableau — le coeur de la protection.
    const order = seedOrder(16);
    for (const k of [2, 4, 8]) {
      const c = composeSlots(16, 'SEEDED', lcg(k), k);
      expect(c.slots[order.indexOf(1)]).toBe(1);
      expect(c.slots[order.indexOf(2)]).toBe(2);
    }
  });

  it('ne protege jamais plus que le tableau ne peut', () => {
    // 16 paires sur un tableau de 16 : 8 ancres au maximum.
    const c = composeSlots(16, 'SEEDED', lcg(3), 99);
    expect(c.seedCount).toBe(maxSeedCount(16, 16));
    expect(c.seedCount).toBe(8);
  });

  it('zero protegee equivaut au tirage au sort integral', () => {
    // ⚠️ Le tirage integral n'est plus une seconde mecanique : c'est le cas k = 0.
    const a = composeSlots(10, 'SEEDED', lcg(21), 0);
    const b = composeSlots(10, 'RANDOM', lcg(21));
    expect(a).toEqual(b);
    expect(a.seedCount).toBe(0);
  });

  it('RANDOM ignore une consigne de protection', () => {
    // Le mode dit « personne n'est protege » : un nombre passe a cote ne doit pas le contredire.
    expect(composeSlots(10, 'RANDOM', lcg(5), 8).seedCount).toBe(0);
  });

  it('annonce zero protegee en tirage integral, plus le nombre federal', () => {
    // Avant, `seedCount` etait calcule PUIS ignore : l'ecran badgeait « TS1..TS4 » des paires
    // que le tirage venait de placer au hasard.
    expect(composeSlots(12, 'RANDOM', lcg(6)).seedCount).toBe(0);
  });

  it('garde les byes aux memes positions quel que soit le nombre de protegees', () => {
    const few = composeSlots(12, 'SEEDED', lcg(7), 2);
    const many = composeSlots(12, 'SEEDED', lcg(8), 8);
    for (let i = 0; i < 16; i++) {
      expect(few.slots[i] === 'BYE').toBe(many.slots[i] === 'BYE');
    }
  });

  it('reste un tableau valide : chaque equipe une fois, quel que soit le nombre', () => {
    for (const k of [0, 2, 4, 8]) {
      const c = composeSlots(13, 'SEEDED', lcg(k + 30), k);
      const teams = c.slots.filter((s): s is number => typeof s === 'number');
      expect([...teams].sort((a, b) => a - b)).toEqual(Array.from({ length: 13 }, (_, i) => i + 1));
    }
  });
});

describe('seedChoices', () => {
  it('ne propose que des puissances de 2', () => {
    // Une bande a moitie remplie mettrait deux paires de meme rang dans des quarts tires au
    // hasard — exactement ce que la regle federale interdit d'arbitrer.
    expect(seedChoices(16, 16)).toEqual([2, 4, 8]);
    expect(seedChoices(32, 24)).toEqual([2, 4, 8, 16]);
  });

  it('ne depasse jamais l effectif reel', () => {
    expect(seedChoices(8, 5)).toEqual([2, 4]);
    expect(seedChoices(4, 4)).toEqual([2]);
  });
});
