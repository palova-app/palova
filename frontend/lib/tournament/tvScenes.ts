import type { DrawMatch, PublicDrawMatch, PublicDrawTeam, PublicTournamentDraw } from '@/lib/api';
import { existingMatches, groupByRound, isLive, matchNumber, playableMatches, progressCounts, roundLabel } from '@/lib/tournament/tournamentDraw';

/**
 * **Ce que raconte l'écran de salle, sans rien dessiner.**
 *
 * L'écran est une suite de SCÈNES de retransmission — une idée par scène, un seul point focal —
 * et plus une rangée d'onglets. Ce module décide lesquelles existent à un instant donné, dans
 * quel ordre, et en extrait les chiffres (surprises, jeux joués, prochain appel). Il ne lit
 * QUE le tableau public : aucune donnée de plus, aucun appel réseau de plus.
 *
 * ⚠️ Il ne rejuge jamais l'état d'un match : `isLive`, `playableMatches`, `progressCounts` et
 * `existingMatches` restent les juges (`lib/tournament/tournamentDraw.ts`). Deux comptages jumeaux
 * finiraient par annoncer deux avancements sur le même écran.
 */

export type TvSceneKey = 'live' | 'play' | 'pairs' | 'stats' | 'podium' | 'rank' | `round-${number}`;
export interface TvScene { key: TvSceneKey; title: string }

/** « Jules Martin » → « Martin ». Un nom de paire tient alors sur une ligne à cinq mètres. */
export function lastName(full: string): string {
  const parts = full.trim().split(/\s+/);
  return parts[parts.length - 1] ?? full;
}

/**
 * « Martin / Durand » — les deux noms de famille d'une paire.
 * ⚠️ Même nom des deux côtés (un couple, des frères) : « Noah & Jade Martin ». Sinon la télé
 * écrit « Martin / Martin », qui ne distingue ni les deux joueurs ni cette paire d'une autre.
 */
export function pairShort(t: { players: [string, string] }): string {
  const [a, b] = t.players.map(lastName);
  if (a.localeCompare(b, 'fr', { sensitivity: 'base' }) === 0) {
    const first = (full: string) => full.trim().split(/\s+/).slice(0, -1).join(' ') || full;
    return `${first(t.players[0])} & ${first(t.players[1])} ${a}`;
  }
  return `${a} / ${b}`;
}

/**
 * Les deux paires qui PEUVENT arriver sur une place encore vide.
 *
 * ⚠️ C'est ce qui remplace « Vainqueur M9 » sur la télé : avant les premiers scores, les deux
 * tiers du plateau étaient des provenances en gris — un écran qui dit « rien ». Ne répond que
 * quand l'amont DIRECT a ses deux paires connues et n'est pas joué ; plus loin, les candidats
 * se comptent par quatre et plus rien ne se lit.
 */
export function slotCandidates(m: DrawMatch | PublicDrawMatch, slot: 1 | 2, all: (DrawMatch | PublicDrawMatch)[]): [PublicDrawTeam, PublicDrawTeam] | null {
  if ((slot === 1 ? m.teamA : m.teamB) != null) return null;
  const up = all.find((x) =>
    (x.winnerToMatchId === m.id && x.winnerToSlot === slot) || (x.loserToMatchId === m.id && x.loserToSlot === slot));
  if (!up || up.winner != null || !up.teamA || !up.teamB) return null;
  return [up.teamA, up.teamB];
}

/**
 * Les matchs dont le résultat vient de TOMBER entre deux lectures.
 *
 * ⚠️ `prev === null` (premier chargement) ne révèle rien : allumer l'écran en rejouant tous les
 * scores du matin serait un feu d'artifice mensonger. Les forfaits d'exemption (`walkover`) ne
 * se révèlent pas non plus — personne n'a joué.
 */
export function newlyDecided(prev: ReadonlyMap<string, 1 | 2 | null> | null, matches: PublicDrawMatch[]): PublicDrawMatch[] {
  if (!prev) return [];
  return matches
    .filter((m) => m.winner != null && !m.walkover && !m.teamABye && !m.teamBBye)
    .filter((m) => prev.has(m.id) && prev.get(m.id) == null)
    .sort((a, b) => a.round - b.round || a.position - b.position);
}

/** L'instantané des vainqueurs, pour la lecture suivante. */
export function winnersSnapshot(matches: PublicDrawMatch[]): Map<string, 1 | 2 | null> {
  return new Map(matches.map((m) => [m.id, m.winner]));
}

export interface Upset { m: PublicDrawMatch; winner: PublicDrawTeam; loser: PublicDrawTeam; loserSeed: number; winnerSeed: number | null; gap: number }

/**
 * Une SURPRISE : une tête de série battue par une paire moins bien classée (ou non classée).
 * `gap` mesure l'ampleur — une paire non classée qui bat la TS 1 est la plus grosse de toutes.
 */
export function upsetOf(m: PublicDrawMatch, teamCount: number): Upset | null {
  if (m.winner == null || m.walkover || !m.teamA || !m.teamB) return null;
  const winner = m.winner === 1 ? m.teamA : m.teamB;
  const loser = m.winner === 1 ? m.teamB : m.teamA;
  if (loser.seed == null) return null;
  if (winner.seed != null && winner.seed < loser.seed) return null;
  const gap = (winner.seed ?? teamCount + 1) - loser.seed;
  return gap > 0 ? { m, winner, loser, loserSeed: loser.seed, winnerSeed: winner.seed, gap } : null;
}

export interface DrawStats {
  scored: number;
  total: number;
  sets: number;
  games: number;
  superTieBreaks: number;
  upsets: Upset[];
  /** Le match le plus disputé : le plus de jeux joués. */
  tightest: PublicDrawMatch | null;
  tightestGames: number;
}

/**
 * ⚠️ Une manche dont le vainqueur marque 10 ou plus est un SUPER TIE-BREAK : aucun format FFT ne
 * joue une manche à dix jeux (le plus long, D2, s'arrête à 9). Ses points ne sont pas des JEUX —
 * les ajouter au total gonflerait « jeux joués » de dix d'un coup.
 */
export function drawStats(draw: PublicTournamentDraw): DrawStats {
  const { scored, total } = progressCounts(draw.matches);
  let sets = 0, games = 0, superTieBreaks = 0, tightestGames = 0;
  let tightest: PublicDrawMatch | null = null;
  const upsets: Upset[] = [];
  for (const m of draw.matches) {
    if (m.winner == null || m.walkover || !m.sets) continue;
    let g = 0;
    for (const [a, b] of m.sets) {
      sets++;
      if (Math.max(a, b) >= 10) superTieBreaks++;
      else g += a + b;
    }
    games += g;
    if (g > tightestGames) { tightestGames = g; tightest = m; }
    const u = upsetOf(m, draw.teamCount);
    if (u) upsets.push(u);
  }
  upsets.sort((a, b) => b.gap - a.gap);
  return { scored, total, sets, games, superTieBreaks, upsets, tightest, tightestGames };
}

/** Toutes les paires engagées, têtes de série d'abord — le mur de présentation. */
export function pairsWall(matches: PublicDrawMatch[]): PublicDrawTeam[] {
  const first = matches.filter((m) => m.round === 1);
  const teams = first.flatMap((m) => [m.teamA, m.teamB]).filter((t): t is PublicDrawTeam => t != null);
  return teams.sort((a, b) =>
    (a.seed ?? Infinity) - (b.seed ?? Infinity) || a.players[0].localeCompare(b.players[0], 'fr'));
}

/** Terrain lisible de loin : le J/A tape souvent « 3 », qui seul sur un écran ne dit rien. */
export const courtName = (label: string): string => (/^\d+$/.test(label.trim()) ? `Terrain ${label.trim()}` : label);

/** Le match annoncé à la suite sur ce terrain, s'il y en a un. */
export function nextOnCourt(matches: PublicDrawMatch[], court: string | null): PublicDrawMatch | null {
  if (!court) return null;
  return callQueue(matches).find((m) => m.courtLabel && courtName(m.courtLabel) === courtName(court)) ?? null;
}

/** Les matchs à appeler : jouables, pas lancés. Ceux dont le terrain est annoncé d'abord, puis
 *  l'ordre du tableau. */
export function callQueue(matches: PublicDrawMatch[]): PublicDrawMatch[] {
  return playableMatches(matches)
    .filter((m) => !isLive(m))
    .sort((a, b) => Number(!a.courtLabel) - Number(!b.courtLabel) || a.round - b.round || a.position - b.position);
}

/**
 * Où mène un résultat — « M17 · places 1 à 4 », ou la place finale quand le match la fige.
 * `null` quand le routage n'est pas connu.
 */
export function destination(m: PublicDrawMatch, side: 'winner' | 'loser', all: PublicDrawMatch[]): string | null {
  const rank = side === 'winner' ? m.winnerRank : m.loserRank;
  if (rank != null) return rank === 1 ? 'remporte le tournoi' : `termine ${rank}ᵉ`;
  const to = side === 'winner' ? m.winnerToMatchId : m.loserToMatchId;
  const target = to ? all.find((x) => x.id === to) : null;
  if (!target) return null;
  const places = target.bracketFrom === target.bracketTo ? `place ${target.bracketFrom}` : `places ${target.bracketFrom} à ${target.bracketTo}`;
  return `M${matchNumber(target, all)} · ${places}`;
}

/**
 * Les scènes, dans l'ordre où elles passent.
 *
 * - Tournoi TERMINÉ : le podium ouvre, puis le classement et les chiffres — plus rien ne se joue.
 * - En cours : ce qui se joue (« En ce moment »), ce qui part (« À l'appel »), puis la
 *   présentation des binômes TANT QU'AUCUN score n'est tombé (après, le tableau parle mieux
 *   qu'eux), les chiffres dès le premier résultat, et le tableau tour par tour.
 *
 * ⚠️ « En ce moment » garde la tête : c'est la seule scène qui répond à « qui joue, là ».
 */
export function tvScenes(draw: PublicTournamentDraw): TvScene[] {
  const out: TvScene[] = [];
  const { scored } = progressCounts(draw.matches);
  const done = draw.drawStatus === 'COMPLETED';
  /**
   * ⚠️ **Un tour dont on ne sait encore RIEN ne passe pas à l'écran** — ni paire connue, ni
   * candidats nommables. C'était la capture qui a lancé la refonte : « Tour 3 », six matchs de
   * « Vainqueur M9 / Perdant M10 » en gris, douze secondes d'une télé qui ne dit rien. Il revient
   * tout seul dès que son amont se joue. Un tournoi terminé les garde tous.
   */
  const knowsSomething = (ms: PublicDrawMatch[]) => ms.some((m) =>
    m.teamA || m.teamB || slotCandidates(m, 1, draw.matches) || slotCandidates(m, 2, draw.matches));
  const rounds = groupByRound(existingMatches(draw.matches, draw.teamCount))
    .filter((g) => done || knowsSomething(g.matches))
    .map((g) => ({ key: `round-${g.round}` as const, title: roundLabel(g.round, draw.rounds) }));

  if (done) {
    if (draw.ranking.length >= 2) out.push({ key: 'podium', title: 'Le podium' });
    if (draw.ranking.length > 0) out.push({ key: 'rank', title: 'Classement' });
    if (scored > 0) out.push({ key: 'stats', title: 'Les chiffres' });
    out.push(...rounds);
    return out;
  }
  if (draw.matches.some((m) => isLive(m))) out.push({ key: 'live', title: 'En ce moment' });
  if (playableMatches(draw.matches).length > 0) out.push({ key: 'play', title: 'À jouer' });
  if (scored === 0) out.push({ key: 'pairs', title: 'Les binômes' });
  if (scored > 0) out.push({ key: 'stats', title: 'Les chiffres' });
  out.push(...rounds);
  if (draw.ranking.length > 0) out.push({ key: 'rank', title: 'Classement' });
  return out;
}
