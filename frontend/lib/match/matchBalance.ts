// L'équilibre d'une partie ouverte, « avec moi dedans » (spec 2026-08-09 §4). Module PUR :
// aucune donnée réseau, aucune horloge. Ne juge jamais les autres joueurs — seulement ce que
// la partie deviendrait si LE LECTEUR prenait la place libre visée.
//
// ⚠️ En 2v2 (padel), le calcul n'est possible que lorsqu'UNE SEULE place est libre : connaître
// mon camp exige de connaître mon coéquipier ET les deux adversaires, donc 3 des 4 places
// doivent déjà être occupées. Avec 2 places libres ou plus, au moins un des deux camps reste
// structurellement incomplet et la fonction rend `null` sans cas particulier à coder à la
// main — c'est aussi, par construction, le moment où la question a le plus de valeur (la
// dernière place).

const THRESHOLD = 0.4;

export interface BalancePlayer {
  team: 1 | 2;
  slot: number | null | undefined;
  level: number | null | undefined;
  isProvisional?: boolean | null;
}

export type BalanceVerdict = 'CLOSE' | 'AHEAD' | 'BEHIND';

export interface BalanceResult {
  verdict: BalanceVerdict;
  targetSlot: number;
  /** La place libre visée est le côté déclaré du lecteur. */
  sideMatch: boolean;
  /** Le lecteur serait le plus haut niveau du terrain, avec au moins 0,4 d'avance sur le 2e. */
  highestOnCourt: boolean;
}

export function computeMatchBalance(
  players: BalancePlayer[],
  capacity: number,
  viewerLevel: number | null,
  viewerSide: 'LEFT' | 'RIGHT' | 'BOTH' | null,
): BalanceResult | null {
  if (viewerLevel == null) return null;
  const half = Math.max(1, Math.floor(capacity / 2));

  const occupied = new Set(players.filter((p) => p.slot != null).map((p) => `${p.team}-${p.slot}`));
  const free: { team: 1 | 2; slot: number }[] = [];
  for (const team of [1, 2] as const) {
    for (let slot = 0; slot < half; slot++) {
      if (!occupied.has(`${team}-${slot}`)) free.push({ team, slot });
    }
  }
  if (free.length !== 1) return null;
  const target = free[0];
  const otherTeam = target.team === 1 ? 2 : 1;

  const teammates = players.filter((p) => p.team === target.team);
  const opponents = players.filter((p) => p.team === otherTeam);
  if (opponents.length !== half || teammates.length !== half - 1) return null;

  const onCourt = [...teammates, ...opponents];
  if (onCourt.some((p) => p.level == null || p.isProvisional)) return null;

  const myTeamLevels = [viewerLevel, ...teammates.map((p) => p.level as number)];
  const otherTeamLevels = opponents.map((p) => p.level as number);
  const myAvg = myTeamLevels.reduce((a, b) => a + b, 0) / myTeamLevels.length;
  const otherAvg = otherTeamLevels.reduce((a, b) => a + b, 0) / otherTeamLevels.length;
  const diff = myAvg - otherAvg;
  const verdict: BalanceVerdict = diff > THRESHOLD ? 'AHEAD' : diff < -THRESHOLD ? 'BEHIND' : 'CLOSE';

  const sideMatch = (viewerSide === 'LEFT' && target.slot === 0) || (viewerSide === 'RIGHT' && target.slot === 1);

  const sorted = [viewerLevel, ...onCourt.map((p) => p.level as number)].sort((a, b) => b - a);
  const highestOnCourt = sorted[0] === viewerLevel && sorted[0] - sorted[1] >= THRESHOLD;

  return { verdict, targetSlot: target.slot, sideMatch, highestOnCourt };
}

export function balanceMainSentence(verdict: BalanceVerdict): string {
  switch (verdict) {
    case 'CLOSE': return 'Avec toi, ça reste serré.';
    case 'AHEAD': return 'Avec toi, ton équipe part devant.';
    case 'BEHIND': return 'Avec toi, ça va piquer.';
  }
}

export function balanceSideMention(targetSlot: number): string {
  return `…et la place libre est à ${targetSlot === 0 ? 'gauche' : 'droite'}, ton côté.`;
}

export const BALANCE_HIGHEST_MENTION = 'Tu seras le plus haut niveau du terrain.';
