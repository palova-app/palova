// « Vous deux » — bilan des matchs joués ENSEMBLE ou L'UN CONTRE L'AUTRE entre le lecteur et
// la cible d'une fiche joueur. Module PUR : aucun accès Prisma, aucune horloge — l'appelant
// (playerProfile.service.ts) fournit les lignes lues en base ; `buildTogetherSummary` les
// re-trie lui-même du plus récent au plus ancien avant de calculer le dernier match ensemble,
// sans faire confiance à l'ordre d'arrivée.
//
// Toujours calculé depuis le POINT DE VUE DU LECTEUR (viewerId) : il ne contient jamais un
// match où le lecteur n'était pas lui-même sur le terrain — c'est ce qui l'autorise à rester
// visible sans l'accord de la cible (cf. spec 2026-08-09 §3.2 et §6.3).

export interface TogetherMatchRow {
  /** Équipe du LECTEUR dans ce match. */
  viewerTeam: number;
  playedAt: Date;
  sets: [number, number][];
  winningTeam: number | null;
  /** Équipe de la CIBLE dans ce même match — undefined si, par construction inattendue,
   *  elle n'y figure pas (garde défensive, ne devrait jamais arriver vu la requête appelante). */
  targetTeam: number | undefined;
}

export interface TogetherLastMatch {
  playedAt: string;
  sets: [number, number][];
  /** Équipe du lecteur — même convention que PlayerMatchSummary.myTeam côté profil. */
  viewerTeam: number;
}

export interface TogetherSummary {
  togetherPlayed: number;
  togetherWins: number;
  againstPlayed: number;
  viewerWinsAgainst: number;
  targetWinsAgainst: number;
  lastTogetherMatch: TogetherLastMatch | null;
}

/**
 * `rows` devrait être trié du plus récent au plus ancien (playedAt desc), mais on ne fait pas
 * confiance à l'ordre d'arrivée de l'appelant (même précédent que `computeResultStats` dans
 * `rating/resultStats.ts`) : `lastTogetherMatch` en dépend directement, un tri ascendant lui
 * ferait silencieusement retenir le match le plus ANCIEN. Renvoie `null` si aucun match commun
 * (ensemble OU l'un contre l'autre) : le bloc doit alors disparaître de l'écran plutôt que
 * d'afficher des zéros.
 */
export function buildTogetherSummary(rows: TogetherMatchRow[]): TogetherSummary | null {
  // Tri défensif : la série dépend de l'ordre (plus récent d'abord), on ne fait pas
  // confiance à l'ordre d'arrivée (certaines requêtes de matchs trient en ascendant).
  const sorted = rows.slice().sort((a, b) => b.playedAt.getTime() - a.playedAt.getTime());
  let togetherPlayed = 0, togetherWins = 0, againstPlayed = 0, viewerWinsAgainst = 0, targetWinsAgainst = 0;
  let lastTogetherMatch: TogetherLastMatch | null = null;

  for (const row of sorted) {
    if (row.targetTeam === undefined) continue;
    const sameTeam = row.targetTeam === row.viewerTeam;
    if (sameTeam) {
      togetherPlayed++;
      if (row.winningTeam === row.viewerTeam) togetherWins++;
      if (!lastTogetherMatch) {
        lastTogetherMatch = { playedAt: row.playedAt.toISOString(), sets: row.sets, viewerTeam: row.viewerTeam };
      }
    } else {
      againstPlayed++;
      if (row.winningTeam === row.viewerTeam) viewerWinsAgainst++;
      else if (row.winningTeam === row.targetTeam) targetWinsAgainst++;
    }
  }

  if (togetherPlayed === 0 && againstPlayed === 0) return null;
  return { togetherPlayed, togetherWins, againstPlayed, viewerWinsAgainst, targetWinsAgainst, lastTogetherMatch };
}
