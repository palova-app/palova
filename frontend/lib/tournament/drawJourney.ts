// Parcours d'une paire dans un tableau, dérivé du seul payload public. Aucun DOM, aucun
// réseau (modèle lib/tournament/markTable.ts). Le payload public ne porte pas de regId : l'identité
// d'une paire est donc la concaténation de ses deux noms — c'est aussi la clé qu'utilise
// la recherche.
import type { PublicDrawMatch, PublicDrawTeam } from '../api';
import { formatSets } from './tournamentDraw';

export interface JourneyTeam {
  key: string;
  players: [string, string];
  seed: number | null;
}

export interface JourneyStep {
  matchId: string;
  round: number;
  label: string;
  /** DONE = joué, LIVE = en cours, PENDING = à jouer. */
  state: 'DONE' | 'LIVE' | 'PENDING';
  won: boolean | null;
  score: string;
  forfeit: boolean;
  opponent: JourneyTeam | null;
  /** Adversaire pas encore connu : le match amont qui le désignera. */
  pendingFrom: { matchId: string; label: string; teams: [string, string][] } | null;
  bracketFrom: number;
  bracketTo: number;
  startedAt: string | null;
  courtLabel: string | null;
}

export function teamKey(t: PublicDrawTeam | null): string | null {
  return t ? t.players.join(' / ') : null;
}

function asJourneyTeam(t: PublicDrawTeam | null): JourneyTeam | null {
  const key = teamKey(t);
  return key && t ? { key, players: t.players, seed: t.seed } : null;
}

/** Toutes les paires présentes dans le tableau, dédupliquées et triées. */
export function listTeams(matches: PublicDrawMatch[]): JourneyTeam[] {
  const byKey = new Map<string, JourneyTeam>();
  for (const m of matches) {
    for (const t of [m.teamA, m.teamB]) {
      const jt = asJourneyTeam(t);
      if (jt && !byKey.has(jt.key)) byKey.set(jt.key, jt);
    }
  }
  return [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key, 'fr'));
}

/** Le match qui alimentera ce slot vide (routage vainqueur ou perdant), s'il existe. */
function sourceMatch(m: PublicDrawMatch, slot: 1 | 2, all: PublicDrawMatch[]): PublicDrawMatch | null {
  return (
    all.find((x) => x.winnerToMatchId === m.id && x.winnerToSlot === slot) ??
    all.find((x) => x.loserToMatchId === m.id && x.loserToSlot === slot) ??
    null
  );
}

/** Les jalons d'une paire, du premier tour au dernier match qui la concerne. */
export function journeyFor(key: string, matches: PublicDrawMatch[]): JourneyStep[] {
  const mine = matches
    .filter((m) => teamKey(m.teamA) === key || teamKey(m.teamB) === key)
    .sort((a, b) => a.round - b.round || a.position - b.position);

  return mine.map((m) => {
    const slot: 1 | 2 = teamKey(m.teamA) === key ? 1 : 2;
    const otherSlot: 1 | 2 = slot === 1 ? 2 : 1;
    const other = otherSlot === 1 ? m.teamA : m.teamB;
    const opponent = asJourneyTeam(other);

    let pendingFrom: JourneyStep['pendingFrom'] = null;
    if (!opponent) {
      const src = sourceMatch(m, otherSlot, matches);
      if (src) {
        pendingFrom = {
          matchId: src.id,
          label: src.label,
          teams: [src.teamA, src.teamB]
            .filter((t): t is PublicDrawTeam => t !== null)
            .map((t) => t.players),
        };
      }
    }

    const state: JourneyStep['state'] =
      m.winner !== null ? 'DONE' : m.startedAt !== null ? 'LIVE' : 'PENDING';

    return {
      matchId: m.id,
      round: m.round,
      label: m.label,
      state,
      won: m.winner === null ? null : m.winner === slot,
      score: formatSets(m.sets),
      forfeit: m.forfeitTeam !== null,
      opponent,
      pendingFrom,
      bracketFrom: m.bracketFrom,
      bracketTo: m.bracketTo,
      startedAt: m.startedAt,
      courtLabel: m.courtLabel,
    };
  });
}
