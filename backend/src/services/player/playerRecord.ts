import { prisma } from '../../db/prisma';
import { buildPlayerAggregateFor, PlayerAggregate } from './playerAggregate';

export interface LevelPoint { playedAt: string; level: number; }

/**
 * Le passif de JEU d'un joueur : son bilan complet et la courbe de son niveau.
 *
 * ⚠️ **Point de passage UNIQUE des TROIS écrans qui montrent le niveau d'un joueur** :
 * sa fiche publique `/joueurs/:id`, son propre onglet « Mon profil › Niveau », et la fiche
 * membre du back-office (`/admin/members/:userId`, porte « Niveau »). Les deux premiers
 * avaient déjà été réunis le 2026-08-11 ; le back-office était resté à part, avec ses propres
 * requêtes — même famille de piège que les « DEUX grilles jumelles » des horaires.
 *
 * ⚠️ **Le bilan porte sur TOUS les clubs**, comme le niveau lui-même (`PlayerRating` est
 * global — cf. `adminSetLevel` : « le club n'est qu'un contexte d'audit »). Le back-office
 * comptait ses victoires et ses partenaires au SEUL club courant tout en affichant à côté le
 * niveau global et le compteur global de matchs : « niveau 4,8 · 12 victoires » se lisait
 * comme si le 4,8 sortait de ces 12 matchs-là. Le reste de la fiche membre (réservations,
 * finances, fidélité) reste club-scopé, et c'est juste : ça, c'est bien le passif AU club.
 */

/** Ce qui compte dans le bilan d'un joueur : tout ce qu'il a réellement joué, tous clubs et
 *  tous sports confondus. Un seul `where` pour les trois écrans, sinon ils annoncent trois
 *  totaux différents pour le même joueur. */
export const playerRecordWhere = (userId: string) => ({
  userId,
  match: { status: 'CONFIRMED' as const },
});

/** Sélection des colonnes nécessaires à `buildPlayerAggregateFor`. */
export const PLAYER_RECORD_SELECT = {
  team: true,
  match: {
    select: {
      playedAt: true,
      sets: true,
      winningTeam: true,
      club: { select: { timezone: true } },
      players: {
        select: {
          userId: true, team: true,
          user: { select: { firstName: true, lastName: true, pseudo: true } },
        },
      },
    },
  },
} as const;

type RecordRow = {
  team: number;
  match: {
    playedAt: Date;
    sets: unknown;
    winningTeam: number | null;
    club: { timezone: string };
    players: Array<{ userId: string; team: number; user: { firstName: string; lastName: string; pseudo: string | null } }>;
  };
};

/** Met en forme des lignes brutes pour le module pur `playerAggregate`. Exporté pour que
 *  `playerProfile.service`, qui a besoin des MÊMES lignes pour paginer l'historique, ne les
 *  relise pas une seconde fois. */
export function aggregateFromRows(userId: string, rows: RecordRow[]): PlayerAggregate {
  return buildPlayerAggregateFor(userId, rows.map((r) => ({
    myTeam: r.team,
    playedAt: r.match.playedAt,
    sets: r.match.sets as [number, number][],
    winningTeam: r.match.winningTeam,
    timezone: r.match.club.timezone,
    players: r.match.players.map((p) => ({
      userId: p.userId, team: p.team,
      firstName: p.user.firstName, lastName: p.user.lastName, pseudo: p.user.pseudo,
    })),
  })));
}

/** Bilan complet d'un joueur (une requête). */
export async function fetchPlayerAggregate(userId: string): Promise<PlayerAggregate> {
  const rows = await prisma.matchPlayer.findMany({
    where: playerRecordWhere(userId),
    orderBy: { match: { playedAt: 'desc' } },
    select: PLAYER_RECORD_SELECT,
  });
  return aggregateFromRows(userId, rows as RecordRow[]);
}

/** Courbe de progression (padel) — même requête que `GET /me/rating/history`, scopée à un
 *  joueur donné. `ratingAfter` est déjà sur l'échelle d'affichage 0-8 (cf. `rating/recompute.ts`,
 *  où before/after passent par `ratingToLevel` avant écriture).
 *  ⚠️ **Tous clubs** : club-scopée, la courbe d'un joueur qui joue ailleurs a des trous que
 *  rien n'explique, et elle ne ressemble plus à celle qu'il lit sur son propre profil. */
export async function fetchPlayerLevelPoints(userId: string): Promise<LevelPoint[]> {
  const rows = await prisma.matchPlayer.findMany({
    where: { userId, ratingAfter: { not: null }, match: { sport: { key: 'padel' }, status: 'CONFIRMED' } },
    orderBy: { match: { playedAt: 'asc' } },
    select: { ratingAfter: true, match: { select: { playedAt: true } } },
  });
  return rows.map((r) => ({ playedAt: r.match.playedAt.toISOString(), level: r.ratingAfter as number }));
}
