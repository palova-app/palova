import { Prisma } from '@prisma/client';
import { reportError } from '../../observability/reportError';
import { SetScore } from './score';
import { applyMatchRatings, decayForInactivity, TeamPlayer } from './match-rating';
import { RatingState } from './glicko2';
import { RD_RELIABLE } from './reliability';
import {
  DEFAULT_RD, DEFAULT_VOLATILITY, SKIP_DEFAULT_LEVEL,
  isProvisional, levelToRating, ratingToLevel,
} from './level';

/**
 * Ce score est-il REJOUABLE ? Contrôle de FORME seulement (paires de nombres finis) — jamais
 * les bornes métier de `validateMatchSets`.
 * ⚠️ Le rejeu reflète l'histoire, il ne la re-juge pas avec les règles d'aujourd'hui : la base
 * porte déjà des super tie-breaks (« 10-8 ») que la grille de saisie actuelle ne produit plus.
 * Les exclure ferait silencieusement DISPARAÎTRE des matchs joués du niveau de leurs joueurs.
 */
export function isReplayableSets(raw: unknown): boolean {
  return Array.isArray(raw) && raw.length > 0 && raw.every(
    (s) => Array.isArray(s) && s.length === 2 && s.every((v) => typeof v === 'number' && Number.isFinite(v)),
  );
}

export interface ReplayBaseline { userId: string; initialSelfLevel: number | null; }

export interface ReplayMatchInput {
  matchId: string;
  playedAt: Date;
  /**
   * Quand ce match a réellement touché les niveaux (`Match.ratingsAppliedAt`). Sert UNIQUEMENT à
   * situer les corrections manuelles du club (cf. `replayRatings`) ; l'ordre des matchs entre
   * eux reste celui du JEU. Absente ⇒ on retombe sur `playedAt`.
   */
  appliedAt?: Date | null;
  sets: [number, number][];
  players: { userId: string; team: 1 | 2 }[];
}

export interface ReplayPlayerState {
  userId: string;
  rating: number; rd: number; volatility: number;
  displayLevel: number; isProvisional: boolean;
  matchesPlayed: number; lastMatchAt: Date | null;
}

export interface ReplayMatchPlayerState { matchId: string; userId: string; before: number; after: number; }

/** Une correction manuelle du niveau par un admin, à sa date. */
export interface ReplayAdjustment { userId: string; at: Date; newLevel: number; }

export interface ReplayOutput { players: ReplayPlayerState[]; matchPlayers: ReplayMatchPlayerState[]; }

interface Live extends RatingState { last: Date | null; matchesPlayed: number; }

/**
 * Rejoue l'historique des matchs (déjà filtré CONFIRMED) sur des calibrations de départ, en
 * traversant au passage les corrections manuelles de niveau.
 * Pur et déterministe : aucune dépendance à la DB ni à l'horloge.
 * Réutilise les mêmes primitives que MatchService.finalize, dans l'ordre des playedAt.
 *
 * ⚠️ Une correction d'admin est un FAIT DATÉ, au même titre qu'un match : l'ignorer revient à
 * l'EFFACER, puisque le rejeu repart de l'auto-évaluation du joueur. C'est resté discret tant
 * que le rejeu ne tournait qu'à l'annulation d'un match ; ça ne l'est plus depuis qu'il tourne
 * à 16 % des confirmations (correctif d'ordre du 2026-08-10).
 * ⚠️ Une correction pose une note FIABLE (`RD_RELIABLE`, non provisoire) : c'est un humain qui
 * l'affirme, exactement ce que fait `adminSetLevel`.
 */
export function replayRatings(
  baselines: ReplayBaseline[],
  matches: ReplayMatchInput[],
  adjustments: ReplayAdjustment[] = [],
): ReplayOutput {
  const live = new Map<string, Live>();
  for (const b of baselines) {
    const rating = levelToRating(b.initialSelfLevel ?? SKIP_DEFAULT_LEVEL);
    live.set(b.userId, { rating, rd: DEFAULT_RD, volatility: DEFAULT_VOLATILITY, last: null, matchesPlayed: 0 });
  }

  const matchPlayers: ReplayMatchPlayerState[] = [];
  const ordered = [...matches].sort((a, b) => a.playedAt.getTime() - b.playedAt.getTime());
  // Corrections restant à traverser, de la plus ancienne à la plus récente.
  const pending = [...adjustments].sort((a, b) => a.at.getTime() - b.at.getTime());
  let next = 0;
  /** Applique toutes les corrections antérieures ou égales à `t`. */
  const catchUp = (t: number): void => {
    while (next < pending.length && pending[next].at.getTime() <= t) {
      const adj = pending[next++];
      const s = live.get(adj.userId);
      // Un joueur hors du rejeu : rien à corriger ici, ce n'est pas une erreur.
      if (s) { s.rating = levelToRating(adj.newLevel); s.rd = RD_RELIABLE; }
    }
  };

  for (const m of ordered) {
    // ⚠️ DEUX HORLOGES, et c'est la date d'APPLICATION qui situe une correction — pas la date de
    // jeu (décision d'Emil du 2026-08-16 : un match confirmé après une correction l'emporte sur
    // elle). Un match se confirme jusqu'à 24 h après avoir été joué : un match JOUÉ avant une
    // correction peut être APPLIQUÉ après elle, et `finalize` l'empile alors sur la note
    // corrigée. Comparer ici les `playedAt` donnait le dernier mot à la correction — les deux
    // calculs jumeaux rendaient 5,9 et 6,0 sur les mêmes données.
    // ⚠️ Ne change RIEN à l'ordre des matchs entre eux, qui reste celui du jeu (10/08).
    catchUp((m.appliedAt ?? m.playedAt).getTime());
    const states: (TeamPlayer & { userId: string; before: number })[] = [];
    for (const p of m.players) {
      const s = live.get(p.userId);
      if (!s) throw new Error(`REPLAY_MISSING_BASELINE:${p.userId}`);
      const days = s.last ? Math.max(0, (m.playedAt.getTime() - s.last.getTime()) / 86400000) : 0;
      const decayed = decayForInactivity({ rating: s.rating, rd: s.rd, volatility: s.volatility }, days);
      states.push({ ...decayed, team: p.team, userId: p.userId, before: ratingToLevel(decayed.rating) });
    }
    const updated = applyMatchRatings(states, m.sets as unknown as SetScore[]);
    for (let i = 0; i < states.length; i++) {
      const s = states[i];
      const u = updated[i];
      const after = ratingToLevel(u.rating);
      matchPlayers.push({ matchId: m.matchId, userId: s.userId, before: s.before, after });
      const cur = live.get(s.userId)!;
      cur.rating = u.rating; cur.rd = u.rd; cur.volatility = u.volatility;
      cur.last = m.playedAt; cur.matchesPlayed += 1;
    }
  }
  // Corrections postérieures au dernier match : elles ont le dernier mot.
  catchUp(Infinity);

  const players: ReplayPlayerState[] = [...live.entries()].map(([userId, s]) => ({
    userId,
    rating: s.rating, rd: s.rd, volatility: s.volatility,
    displayLevel: ratingToLevel(s.rating), isProvisional: isProvisional(s.rd),
    matchesPlayed: s.matchesPlayed, lastMatchAt: s.last,
  }));

  return { players, matchPlayers };
}

/** Découpe en lots. Postgres plafonne à 65535 paramètres par requête. */
export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Lignes PlayerRating réellement à écrire : celles qui EXISTENT (le rejeu n'en crée jamais)
 * et dont au moins un champ change. `lastMatchAt` se compare par instant, pas par identité
 * d'objet — deux `Date` égales sont deux objets différents.
 */
export function ratingsToWrite(
  replayed: ReplayPlayerState[],
  current: Map<string, ReplayPlayerState>,
): ReplayPlayerState[] {
  return replayed.filter((p) => {
    const was = current.get(p.userId);
    if (!was) return false; // pas de ligne en base : le rejeu n'en crée pas
    return was.rating !== p.rating || was.rd !== p.rd || was.volatility !== p.volatility
      || was.displayLevel !== p.displayLevel || was.isProvisional !== p.isProvisional
      || was.matchesPlayed !== p.matchesPlayed
      || (was.lastMatchAt?.getTime() ?? null) !== (p.lastMatchAt?.getTime() ?? null);
  });
}

/**
 * Snapshots de match réellement à écrire. Un rejeu recalcule TOUT l'historique, mais annuler
 * un match récent n'en change presque rien — mesuré sur la base dev : 81 lignes sur 356.
 */
export function snapshotsToWrite(
  replayed: ReplayMatchPlayerState[],
  current: Map<string, { before: number | null; after: number | null }>,
): ReplayMatchPlayerState[] {
  return replayed.filter((mp) => {
    const was = current.get(`${mp.matchId}:${mp.userId}`);
    return !was || was.before !== mp.before || was.after !== mp.after;
  });
}

/**
 * Lignes par requête groupée. Postgres plafonne à 65535 PARAMÈTRES : 2000 lignes × 8 colonnes
 * = 16 000, large sous le plafond tout en gardant les allers-retours rares.
 */
const WRITE_CHUNK = 2000;

/**
 * Écrit les niveaux en UNE requête par lot, au lieu d'un aller-retour par ligne.
 * ⚠️ Mesuré sur la base dev : 1,20 ms/ligne en séquentiel contre 0,046 en groupé — ×26. Le
 * rejeu vit dans une transaction Serializable de 5 s (défaut Prisma) et c'est le SEUL chemin
 * de réparation d'un niveau abîmé : il ne doit jamais expirer.
 * ⚠️ Paralléliser les updates Prisma ne sert à rien (mesuré : 554 ms contre 472) — une
 * transaction tient une seule connexion, qui sérialise de toute façon.
 * ⚠️ `updated_at` est posé À LA MAIN : `@updatedAt` est une gentillesse du client Prisma,
 * que le SQL brut court-circuite.
 */
async function writeRatings(
  tx: Prisma.TransactionClient, sportId: string, rows: ReplayPlayerState[],
): Promise<void> {
  for (const lot of chunk(rows, WRITE_CHUNK)) {
    const values = lot.map((p) => Prisma.sql`(${p.userId}, ${p.rating}::double precision,
      ${p.rd}::double precision, ${p.volatility}::double precision, ${p.displayLevel}::double precision,
      ${p.isProvisional}::boolean, ${p.matchesPlayed}::integer, ${p.lastMatchAt}::timestamptz)`);
    await tx.$executeRaw`
      UPDATE player_ratings AS pr
      SET rating = v.rating, rd = v.rd, volatility = v.volatility, display_level = v.display_level,
          is_provisional = v.is_provisional, matches_played = v.matches_played,
          last_match_at = v.last_match_at, updated_at = now()
      FROM (VALUES ${Prisma.join(values)}) AS v(user_id, rating, rd, volatility, display_level,
                                                is_provisional, matches_played, last_match_at)
      WHERE pr.user_id = v.user_id AND pr.sport_id = ${sportId}`;
  }
}

/** Même principe pour les snapshots de match (4 lignes par match : le gros du volume). */
async function writeSnapshots(
  tx: Prisma.TransactionClient, rows: ReplayMatchPlayerState[],
): Promise<void> {
  for (const lot of chunk(rows, WRITE_CHUNK)) {
    const values = lot.map((mp) => Prisma.sql`(${mp.matchId}, ${mp.userId},
      ${mp.before}::double precision, ${mp.after}::double precision)`);
    await tx.$executeRaw`
      UPDATE match_players AS mp
      SET rating_before = v.rating_before, rating_after = v.rating_after
      FROM (VALUES ${Prisma.join(values)}) AS v(match_id, user_id, rating_before, rating_after)
      WHERE mp.match_id = v.match_id AND mp.user_id = v.user_id`;
  }
}

/**
 * Recalcule les niveaux d'un sport par rejeu complet des matchs CONFIRMED, dans la transaction `tx`.
 * `extraUserIds` = joueurs à inclure même s'ils n'ont plus de match confirmé (ex. les 4 du match
 * qu'on vient d'annuler) afin qu'ils retombent sur leur calibration.
 * Les joueurs sans ligne PlayerRating sont ignorés (pas de ligne créée).
 */
export async function recomputeSportRatings(
  tx: Prisma.TransactionClient,
  sportId: string,
  extraUserIds: string[] = [],
): Promise<void> {
  const confirmed = await tx.match.findMany({
    // MÊME périmètre que `finalize` : un match amical est confirmé mais n'a JAMAIS touché le
    // niveau. Sans `competitive`, le rejeu le fait compter — et la divergence entre les deux
    // chemins n'apparaît qu'au premier match annulé, très longtemps après coup.
    // ⚠️ `ratingsAppliedAt` ferme le SECOND trou de ce périmètre : un match confirmé alors que
    // le club avait coupé le système de niveau est `CONFIRMED` + `competitive`, mais `finalize`
    // l'a laissé sans date d'application — il n'a jamais compté. Sans ce filtre, le premier
    // rejeu venu le fait compter rétroactivement, et des joueurs voient leur niveau bouger sans
    // avoir joué. C'est aussi la date que `finalize` pose AVANT de déclencher son propre rejeu.
    where: { sportId, status: 'CONFIRMED', competitive: true, ratingsAppliedAt: { not: null } },
    orderBy: { playedAt: 'asc' },
    // `ratingBefore/After` : lus pour ne réécrire que ce qui change (cf. plus bas). Gratuit,
    // c'est la même requête.
    select: {
      id: true, playedAt: true, sets: true, ratingsAppliedAt: true,
      players: { select: { userId: true, team: true, ratingBefore: true, ratingAfter: true } },
    },
  });
  const playable = confirmed.filter((m) => isReplayableSets(m.sets));
  if (playable.length !== confirmed.length) {
    // Ne JAMAIS laisser une ligne historique illisible annuler toute la transaction : elle
    // emporterait avec elle l'annulation de match qui a déclenché ce rejeu. On les écarte —
    // elles n'ont, par construction, jamais été appliquées — mais on les nomme.
    const ignored = confirmed.filter((m) => !isReplayableSets(m.sets)).map((m) => m.id);
    reportError(new Error(`REPLAY_SKIPPED_MALFORMED_SETS:${ignored.join(',')}`), { source: 'recomputeSportRatings', sportId });
  }

  const userIds = new Set<string>(extraUserIds);
  for (const m of playable) for (const p of m.players) userIds.add(p.userId);

  const rows = await tx.playerRating.findMany({
    where: { sportId, userId: { in: [...userIds] } },
    // Tous les champs recalculés : lus pour n'écrire que ce qui change (cf. `ratingsToWrite`).
    select: {
      userId: true, initialSelfLevel: true, rating: true, rd: true, volatility: true,
      displayLevel: true, isProvisional: true, matchesPlayed: true, lastMatchAt: true,
    },
  });
  const selfLevel = new Map(rows.map((r) => [r.userId, r.initialSelfLevel]));
  const currentRatings = new Map(rows.map((r) => [r.userId, r as ReplayPlayerState]));
  const baselines: ReplayBaseline[] = [...userIds].map((userId) => ({
    userId, initialSelfLevel: selfLevel.get(userId) ?? null,
  }));

  const matches: ReplayMatchInput[] = playable.map((m) => ({
    matchId: m.id,
    playedAt: m.playedAt,
    // Situe les corrections manuelles du club dans l'ordre d'APPLICATION (cf. `replayRatings`).
    appliedAt: m.ratingsAppliedAt,
    sets: m.sets as unknown as [number, number][],
    players: m.players.map((p) => ({ userId: p.userId, team: p.team as 1 | 2 })),
  }));

  // ⚠️ Les corrections manuelles du club sont des faits datés à REJOUER, pas du bruit : sans
  // elles, le rejeu repart de l'auto-évaluation du joueur et efface silencieusement le travail
  // de l'admin. Chargées pour TOUT le sport (comme les matchs), le rejeu ne garde que les
  // joueurs qu'il connaît.
  const adjRows = await tx.playerRatingAdjustment.findMany({
    where: { sportId },
    orderBy: { createdAt: 'asc' },
    select: { userId: true, createdAt: true, newLevel: true },
  });
  const adjustments: ReplayAdjustment[] = adjRows.map((a) => ({
    userId: a.userId, at: a.createdAt, newLevel: a.newLevel,
  }));

  const out = replayRatings(baselines, matches, adjustments);

  const currentSnapshots = new Map<string, { before: number | null; after: number | null }>();
  for (const m of playable) {
    for (const p of m.players) currentSnapshots.set(`${m.id}:${p.userId}`, { before: p.ratingBefore, after: p.ratingAfter });
  }

  await writeRatings(tx, sportId, ratingsToWrite(out.players, currentRatings));
  await writeSnapshots(tx, snapshotsToWrite(out.matchPlayers, currentSnapshots));
}
