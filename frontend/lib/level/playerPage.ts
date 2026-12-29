import type { DrawStatus, MyTournamentDraw, TournamentParticipant } from '@/lib/api';
import { isLive } from '@/lib/tournament/tournamentDraw';
import { matchTeamKey } from '@/components/tournament/DrawMatchCard';

/**
 * **Les règles de la page joueur d'un tournoi, sans DOM.**
 *
 * ⚠️ Aucune ne REFAIT un calcul qui existe ailleurs : l'état d'un match vient d'`isLive`,
 * la clé d'une paire de `matchTeamKey`, l'ordre des paires du serveur.
 */

/** Au-delà, « En ce moment » renvoie au tableau : l'accueil n'est pas le tableau. */
export const LIVE_NOW_MAX = 4;

/** Confirmés puis liste d'attente, dans l'ordre reçu. ⚠️ Jamais retrié : l'ordre est celui du tirage. */
export function splitPairs(ps: TournamentParticipant[]) {
  return {
    confirmed: ps.filter((p) => p.status === 'CONFIRMED'),
    waitlist: ps.filter((p) => p.status === 'WAITLISTED'),
  };
}

/** Les matchs sur le court en ce moment. */
export function liveMatches<M extends { startedAt: string | null; winner: 1 | 2 | null }>(ms: M[]): M[] {
  return ms.filter(isLive).slice(0, LIVE_NOW_MAX);
}

/**
 * Les trois premiers, seulement une fois le tournoi TERMINÉ — en cours, un podium
 * annoncerait un vainqueur qui n'a pas encore gagné (règle de `DrawRanking`).
 */
export function podiumOf<R extends { rank: number }>(ranking: R[], status: DrawStatus): R[] {
  return status === 'COMPLETED' ? ranking.filter((r) => r.rank <= 3).sort((a, b) => a.rank - b.rank) : [];
}

/**
 * La clé de surlignage de MA paire.
 * ⚠️ Elle part de `MyTournamentDraw`, servi par la route AUTHENTIFIÉE : c'est le compte qui
 * identifie le lecteur, jamais un rapprochement de noms fait ici.
 */
export function myTeamKey(me: MyTournamentDraw | null): string | null {
  return me ? matchTeamKey(me.team) : null;
}
