import { downstreamKeys } from './bracket';
import type { Composition, EngineMatch, SlotState } from './types';

/**
 * Propagation du tableau : les byes se résolvent tout seuls (walkover, fantômes en
 * cascade) et chaque résultat coule vers winnerTo/loserTo. La stratégie est le
 * « recompute » : plutôt que de muter incrémentalement, on vide les slots des tours
 * ≥ 2, on garde les résultats HUMAINS, et on repropage tout — enterScore/clearScore/
 * resetDraw deviennent triviaux et incorruptibles.
 */

const isRealTeam = (s: SlotState): s is { team: number } => s !== null && s !== 'BYE';

/** Un résultat humain = saisi (manches ou forfait) — un walkover a `winner` seul. */
const isHumanResult = (m: EngineMatch): boolean =>
  m.winner !== null && (m.sets !== null || m.forfeitTeam !== null);

/** Pose la composition dans les slots du tour 1 (slot i ↔ match ⌈(i+1)/2⌉, côté i%2). */
export function fillFirstRound(matches: EngineMatch[], slots: Composition['slots']): void {
  const r1 = matches
    .filter((m) => m.round === 1)
    .sort((a, b) => a.position - b.position);
  slots.forEach((entry, i) => {
    r1[Math.floor(i / 2)].slots[i % 2] = entry === 'BYE' ? 'BYE' : { team: entry };
  });
}

/**
 * Un seul passage par tour croissant suffit (les cibles sont toujours au tour suivant) :
 * résout les walkovers (réel vs BYE) et les fantômes (BYE vs BYE), abandonne les
 * résultats humains orphelins (équipes disparues — filet de sûreté, le service
 * l'empêche en amont), et pousse vainqueur/perdant vers l'aval.
 */
export function propagate(matches: EngineMatch[]): void {
  const index = new Map(matches.map((m) => [m.key, m]));
  const sorted = [...matches].sort((a, b) => a.round - b.round || a.position - b.position);
  for (const m of sorted) {
    const [s1, s2] = m.slots;
    if (isHumanResult(m) && !(isRealTeam(s1) && isRealTeam(s2))) {
      m.sets = null;
      m.winner = null;
      m.forfeitTeam = null;
    }
    const resolved = s1 !== null && s2 !== null;
    if (m.winner === null && resolved) {
      if (!isRealTeam(s1) && !isRealTeam(s2)) m.winner = 1; // fantôme
      else if (!isRealTeam(s1)) m.winner = 2; // walkover
      else if (!isRealTeam(s2)) m.winner = 1; // walkover
      // deux équipes réelles → attend la saisie humaine
    }
    if (m.winner !== null && resolved) {
      const winnerEntity = m.slots[m.winner - 1] as SlotState;
      const loserEntity = m.slots[2 - m.winner] as SlotState;
      if (m.winnerTo) index.get(m.winnerTo.key)!.slots[m.winnerTo.slot - 1] = winnerEntity;
      if (m.loserTo) index.get(m.loserTo.key)!.slots[m.loserTo.slot - 1] = loserEntity;
    }
  }
}

/** Vide les tours ≥ 2 et les vainqueurs automatiques, garde les résultats humains, repropage. */
export function recomputeFlow(matches: EngineMatch[]): void {
  for (const m of matches) {
    if (m.round >= 2) m.slots = [null, null];
    if (!isHumanResult(m)) m.winner = null;
  }
  propagate(matches);
}

/** Vrai si un résultat HUMAIN existe dans la clôture aval (garde DOWNSTREAM_SCORED). */
export function downstreamScored(matches: EngineMatch[], key: string): boolean {
  const down = downstreamKeys(matches, key);
  return matches.some((m) => down.has(m.key) && isHumanResult(m));
}

/** Classement partiel : les rangs terminaux résolus, équipes réelles seulement. */
export function ranking(matches: EngineMatch[]): { rank: number; team: number }[] {
  const out: { rank: number; team: number }[] = [];
  for (const m of matches) {
    if (m.winnerRank !== null && m.winner !== null) {
      const winner = m.slots[m.winner - 1];
      const loser = m.slots[2 - m.winner];
      if (isRealTeam(winner)) out.push({ rank: m.winnerRank, team: winner.team });
      if (isRealTeam(loser)) out.push({ rank: m.loserRank!, team: loser.team });
    }
  }
  return out.sort((a, b) => a.rank - b.rank);
}

/** Vrai quand tous les matchs sont résolus (les byes se résolvent seuls dès la propagation). */
export function isComplete(matches: EngineMatch[]): boolean {
  return matches.every((m) => m.winner !== null);
}
