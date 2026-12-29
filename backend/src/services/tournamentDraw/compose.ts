import { bracketSize, seedOrder } from './bracket';
import type { Composition, DrawMode, Rng, TeamInput } from './types';

/**
 * Composition du tour 1 : qui joue où.
 * - SEEDED (réglementaire) : TS placées aux ancres par poids de paire, avec
 *   permutation intra-bande au RNG ({3,4} tirées entre les quarts, {5..8} entre
 *   elles…), le reste tiré au sort sur les positions restantes.
 * - RANDOM (tirage intégral) : toutes les équipes tirées au sort.
 * Les byes restent aux positions structurelles dans les deux modes (face aux TS).
 */

const range = (from: number, to: number): number[] =>
  Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

function shuffle<T>(arr: T[], rng: Rng): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Tri de composition : poids saisi DESC (nulls derniers) → rating moyen DESC → ordre d'inscription. */
export function seedTeams(teams: TeamInput[]): TeamInput[] {
  return [...teams].sort((a, b) => {
    if (a.seedWeight != null || b.seedWeight != null) {
      if (a.seedWeight == null) return 1;
      if (b.seedWeight == null) return -1;
      if (a.seedWeight !== b.seedWeight) return b.seedWeight - a.seedWeight;
    }
    if (a.avgRating !== b.avgRating) return b.avgRating - a.avgRating;
    return a.createdAt.getTime() - b.createdAt.getTime();
  });
}

/**
 * Nombre de têtes de série — Guide de la compétition padel (FFT), Chapitre I :
 * « égal à la moitié des places du tour auquel la paire la mieux classée est admise
 * […] et au maximum de la moitié de l'effectif du tableau ».
 *
 * Le tour d'entrée dépend des exempts : sans exempt tout le monde entre au tour 1
 * (S places → S/2 TS) ; dès qu'il y a un exempt la meilleure paire entre au tour 2
 * (S/2 places → S/4 TS). ⚠️ Ne pas simplifier en S/4 : c'était le bug d'origine, qui
 * ne donnait que la moitié des TS requises sur un tableau plein (16 paires → 4 au
 * lieu de 8), laissant les paires 5-8 tirées au hasard au lieu d'être réparties.
 *
 * Plancher supplémentaire à `byes` : les exempts reviennent aux mieux classées, donc
 * autant de paires doivent être placées de façon déterministe — sinon le tirage du
 * reste pourrait offrir un exempt à une paire moins bien classée.
 */
export function seedCount(size: number, byes: number, n: number): number {
  const entryRoundPlaces = byes > 0 ? size / 2 : size;
  return Math.min(Math.max(entryRoundPlaces / 2, byes, 2), n, size / 2);
}

/** Le plus de têtes de série qu'un tableau puisse protéger : une par ancre, et pas plus de paires qu'il n'y en a. */
export function maxSeedCount(size: number, n: number): number {
  return Math.min(n, size / 2);
}

/**
 * Les nombres de têtes de série proposables : les puissances de 2 qui tiennent dans le
 * tableau. ⚠️ Pas n'importe quel entier — les TS se placent par BANDES ({1},{2},{3,4},
 * {5..8}…), et une bande à moitié remplie mettrait deux paires de même rang dans des
 * quarts choisis au hasard, ce que la règle fédérale interdit précisément d'arbitrer.
 */
export function seedChoices(size: number, n: number): number[] {
  const max = maxSeedCount(size, n);
  const out: number[] = [];
  for (let k = 2; k <= max; k *= 2) out.push(k);
  return out;
}

/**
 * Compose le tour 1.
 *
 * `protectedSeeds` = combien de paires sont placées à leur rang ; le reste est tiré au sort.
 * Omis, c'est le nombre fédéral (`seedCount`). Le mode `RANDOM` force **zéro** protégée : le
 * tirage au sort intégral n'est donc plus une deuxième mécanique, c'est le cas `k = 0` de la
 * même — une seule façon de composer, qui ne peut plus diverger d'elle-même.
 *
 * ⚠️ **Moins de protégées que d'exempts, et les exemptions se tirent au sort.** La règle
 * fédérale veut qu'elles reviennent aux mieux classées, ce que garantit le plancher `byes` de
 * `seedCount`. Un J/A qui descend sous ce seuil le fait exprès ; l'écran doit le lui dire, le
 * moteur ne le corrige pas en douce.
 */
export function composeSlots(n: number, mode: DrawMode, rng: Rng, protectedSeeds?: number): Composition {
  const size = bracketSize(n);
  const byeCount = size - n;
  const k = mode === 'RANDOM'
    ? 0
    : Math.max(0, Math.min(protectedSeeds ?? seedCount(size, byeCount, n), maxSeedCount(size, n)));
  const order = seedOrder(size);
  const slotOf = (orderValue: number) => order.indexOf(orderValue);

  // Byes aux positions des seeds fictifs size, size−1, … (complémentaires des TS 1..B).
  const slots: (number | 'BYE')[] = Array(size).fill('BYE');

  // TS 1..k par bandes {1},{2},{3,4},{5..8},{9..16},… — permutation intra-bande.
  // À k = 0 la boucle ne fait rien et tout passe par le tirage ci-dessous.
  let bandStart = 1;
  while (bandStart <= k) {
    const bandEnd = Math.min(k, bandStart <= 2 ? bandStart : bandStart * 2 - 2);
    const ranks = range(bandStart, bandEnd);
    const anchors = shuffle(ranks.map(slotOf), rng);
    ranks.forEach((rank, i) => {
      slots[anchors[i]] = rank;
    });
    bandStart = bandEnd + 1;
  }

  // Le reste tiré au sort sur les positions restantes.
  const restRanks = range(k + 1, n);
  const restSlots = shuffle(range(k + 1, size - byeCount).map(slotOf), rng);
  restRanks.forEach((rank, i) => {
    slots[restSlots[i]] = rank;
  });

  return { size, byeCount, seedCount: k, slots };
}
