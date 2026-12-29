import { prisma } from '../../db/prisma';
import { canViewStats } from './statsVisibility';
import { pairBlocked } from '../chat/userBlock';
import { RatingService, RatingDisplay } from '../rating/rating.service';
import { notifyStatsAccessRequested } from '../../email/notifications';
import { PlayingSide, Handedness } from '@prisma/client';
import { buildTogetherSummary, TogetherMatchRow, TogetherSummary } from './playerTogether';
import { PlayerAggregate } from './playerAggregate';
import { aggregateFromRows, fetchPlayerLevelPoints, playerRecordWhere } from './playerRecord';
import { matchHasPlayer } from '../match/playerMatchSearch';
import { FftRankingService, type FftBadge } from '../fftRanking/fftRanking.service';

const fftRankingService = new FftRankingService();

const USER_SEL = { id: true, firstName: true, lastName: true, pseudo: true, avatarUrl: true, playingSide: true, dominantHand: true } as const;
const DEFAULT_MATCHES_LIMIT = 10;
const MAX_MATCHES_LIMIT = 50;

export interface PlayerProfileHeader {
  userId: string;
  firstName: string;
  lastName: string;
  pseudo: string | null;
  avatarUrl: string | null;
  level: RatingDisplay;
  sharedClubs: { id: string; name: string; slug: string }[];
  playingSide: PlayingSide | null;
  dominantHand: Handedness | null;
  /** Socle factuel, TOUJOURS visible (spec §3.3, indépendant du réglage de confidentialité) :
   *  date du tout premier match confirmé (tous clubs), null si aucun. */
  playingSince: string | null;
  /** Nombre total de matchs confirmés (tous clubs) — TOUJOURS visible, même socle que ci-dessus. */
  totalMatches: number;
  /** Le lecteur EST le sujet. ⚠️ Ne pas le déduire côté client d'un `canRequestStats` à faux :
   *  il l'est aussi sur un profil bloqué. Depuis que « Mon profil › Niveau » mène à sa propre
   *  fiche (2026-08-11), ce cas n'est plus théorique — sans lui, l'écran proposait
   *  « Envoyer un message » à soi-même, geste que le serveur refuse (CANNOT_MESSAGE_SELF). */
  isMe: boolean;
}

export interface PlayerMatchParticipant {
  userId: string;
  team: number;
  firstName: string;
  lastName: string;
  pseudo: string | null;
  /** Vaut vrai pour le SUJET de la page profil (pas pour le visiteur) — champ nommé isMe pour
   *  rester structurellement compatible avec computePlayerStats/splitTeams côté frontend, qui
   *  n'exigent que ce nom de champ, quel que soit son sens exact. */
  isMe: boolean;
  /** Niveau de ce joueur **au moment du match** (`ratingBefore`), sur l'échelle d'affichage 0-8.
   *  `null` quand le match n'était pas classé, ou avant la mise en service du niveau — l'écran
   *  n'affiche alors rien plutôt qu'un zéro.
   *  ⚠️ C'est `ratingBefore` et non `ratingAfter` : on montre les forces en présence telles
   *  qu'elles étaient à l'engagement, pas le résultat du match relu à l'envers. */
  level: number | null;
}

export interface PlayerMatchSummary {
  matchId: string;
  /** Toujours 'CONFIRMED' : la requête ne remonte que des matchs confirmés. Champ porté
   *  explicitement pour que la structure reste assignable à StatsMatch (lib/level/playerStats.ts
   *  côté frontend), qui l'exige pour filtrer — computePlayerStats() est réutilisé tel quel. */
  status: 'CONFIRMED';
  sets: [number, number][];
  playedAt: string;
  winningTeam: number | null;
  myTeam: number;
  players: PlayerMatchParticipant[];
  /** Ce que ce match a fait au niveau du SUJET (`ratingAfter − ratingBefore`), sur l'échelle
   *  0-8. `null` quand le match n'était pas classé, ou que le rating n'a pas encore été
   *  appliqué. C'est le « +0,06 » affiché : sans lui, la courbe de progression monte et
   *  descend sans qu'on puisse relier un mouvement à un match. */
  levelDelta: number | null;
}

export interface LevelPoint { playedAt: string; level: number; }

/** Pourquoi les stats restent fermées. ⚠️ Sert à ne PAS accuser la cible d'un refus qui vient
 *  du lecteur : « X n'a pas ouvert ses statistiques » était faux — et vexant — quand X les
 *  avait bien ouvertes à ses clubs et que c'est le lecteur qui n'en partage aucun. */
export type StatsClosedReason = 'BLOCKED' | 'NOBODY' | 'FRIENDS_ONLY' | 'CLUB_MEMBERS_ONLY';

export interface PlayerProfileDTO {
  header: PlayerProfileHeader;
  canViewStats: boolean;
  /** Rang FFT daté — servi selon la MÊME règle que les statistiques (`canViewStats`). */
  fftRanking: FftBadge | null;
  /** `null` quand les stats sont visibles. */
  statsClosedReason: StatsClosedReason | null;
  /** Faux pour soi-même (rien à demander) et pour une cible bloquée (le bouton doit disparaître,
   *  cf. spec — un profil simplement fermé, lui, garde le bouton). */
  canRequestStats: boolean;
  matches: PlayerMatchSummary[];
  /** Nombre de matchs répondant à la recherche (tout l'historique si elle est vide) — c'est ce
   *  qui permet d'annoncer « 5 matchs trouvés » sans confondre le total avec la page servie. */
  matchesTotal: number;
  hasMoreMatches: boolean;
  /** Toujours calculé (sauf blocage ou vue sur soi-même) — cf. spec §3.2 et §6.3. */
  together: TogetherSummary | null;
  /** Courbe de progression de la CIBLE — vide tant que canViewStats est faux. */
  levelPoints: LevelPoint[];
  /** Bilan sur l'historique COMPLET, `null` tant que canViewStats est faux.
   *  ⚠️ Ne jamais le recalculer côté client depuis `matches` : celui-ci n'est qu'une PAGE
   *  (10 matchs par défaut), et le bilan afficherait « 10 matchs » sous un en-tête annonçant
   *  le vrai total — le bug que ce champ existe pour supprimer. */
  stats: PlayerAggregate | null;
}

export class PlayerProfileService {
  private ratingService = new RatingService();

  private canonicalPair(a: string, b: string): { userAId: string; userBId: string } {
    return a < b ? { userAId: a, userBId: b } : { userAId: b, userBId: a };
  }

  /** Les clubs d'une personne : adhésion ACTIVE (`ClubMembership`) **ou** appartenance au
   *  staff (`ClubMember`).
   *  ⚠️ Les DEUX tables, jamais une seule — même piège que `insider` (publication du site
   *  club) : le gérant et l'accueil ne sont pas adhérents de leur propre club. En ne lisant
   *  que `ClubMembership`, ils ne partageaient de club avec PERSONNE, donc ne voyaient les
   *  stats d'aucun de leurs membres — et l'écran leur répondait que c'était le joueur qui
   *  n'avait rien ouvert. */
  private async clubIdsOf(userId: string): Promise<string[]> {
    const [subscribed, staff] = await Promise.all([
      prisma.clubMembership.findMany({ where: { userId, status: 'ACTIVE' }, select: { clubId: true } }),
      prisma.clubMember.findMany({ where: { userId }, select: { clubId: true } }),
    ]);
    return [...new Set([...subscribed, ...staff].map((r) => r.clubId))];
  }

  /** Clubs ACTIFS communs — sert au boolean CLUB_MEMBERS ET à la ligne « Membre de… » de
   *  l'entête (jamais les clubs du target seul : ça révélerait où il joue même profil fermé). */
  private async sharedActiveClubs(viewerId: string, targetId: string): Promise<{ id: string; name: string; slug: string }[]> {
    const [mine, theirs] = await Promise.all([this.clubIdsOf(viewerId), this.clubIdsOf(targetId)]);
    const common = mine.filter((id) => theirs.includes(id));
    if (common.length === 0) return [];
    return prisma.club.findMany({
      where: { id: { in: common }, status: 'ACTIVE' },
      select: { id: true, name: true, slug: true },
    });
  }

  /** Lignes brutes pour `buildTogetherSummary` — matchs confirmés où viewer ET target jouent
   *  tous les deux, du plus récent au plus ancien. */
  private async fetchTogetherRows(viewerId: string, targetId: string): Promise<TogetherMatchRow[]> {
    const rows = await prisma.matchPlayer.findMany({
      where: { userId: viewerId, match: { status: 'CONFIRMED', players: { some: { userId: targetId } } } },
      orderBy: { match: { playedAt: 'desc' } },
      select: {
        team: true,
        match: { select: { playedAt: true, sets: true, winningTeam: true, players: { select: { userId: true, team: true } } } },
      },
    });
    return rows.map((r) => ({
      viewerTeam: r.team,
      playedAt: r.match.playedAt,
      sets: r.match.sets as [number, number][],
      winningTeam: r.match.winningTeam,
      targetTeam: r.match.players.find((p) => p.userId === targetId)?.team,
    }));
  }

  /** Courbe de progression (padel) de `userId`. ⚠️ Déléguée à `playerRecord`, partagée avec la
   *  fiche membre du back-office : deux requêtes jumelles dessineraient deux courbes. */
  private fetchLevelPoints(userId: string): Promise<LevelPoint[]> {
    return fetchPlayerLevelPoints(userId);
  }

  /** Socle toujours visible (spec §3.3) : date du premier match confirmé (tous clubs) + total.
   *  `playedAt` vit sur `Match`, pas sur `MatchPlayer` : `aggregate` ne peut pas en faire un
   *  MIN directement (il ne porte que sur les champs scalaires du modèle agrégé), d'où les deux
   *  requêtes séparées plutôt qu'un seul aggregate. */
  private async fetchSocle(userId: string): Promise<{ playingSince: string | null; totalMatches: number }> {
    const [totalMatches, first] = await Promise.all([
      prisma.matchPlayer.count({ where: { userId, match: { status: 'CONFIRMED' } } }),
      prisma.matchPlayer.findFirst({
        where: { userId, match: { status: 'CONFIRMED' } },
        orderBy: { match: { playedAt: 'asc' } },
        select: { match: { select: { playedAt: true } } },
      }),
    ]);
    return { playingSince: first?.match.playedAt.toISOString() ?? null, totalMatches };
  }

  async getProfile(
    viewerId: string,
    targetId: string,
    matchesLimit: number = DEFAULT_MATCHES_LIMIT,
    /** Recherche d'un partenaire/adversaire dans l'historique — ne filtre QUE `matches`. */
    playerQuery: string = '',
  ): Promise<PlayerProfileDTO> {
    const limit = matchesLimit > 0 ? Math.min(MAX_MATCHES_LIMIT, matchesLimit) : DEFAULT_MATCHES_LIMIT;
    const target = await prisma.user.findUnique({ where: { id: targetId }, select: { ...USER_SEL, statsVisibility: true, deletedAt: true } });
    if (!target || target.deletedAt) throw new Error('PLAYER_NOT_FOUND');

    const [blocked, sharedClubs, friendship, level, togetherRows, socle] = await Promise.all([
      pairBlocked(viewerId, targetId),
      this.sharedActiveClubs(viewerId, targetId),
      viewerId === targetId ? null : prisma.friendship.findUnique({ where: { userAId_userBId: this.canonicalPair(viewerId, targetId) }, select: { status: true } }),
      this.ratingService.getForDisplay(targetId, 'padel'),
      viewerId === targetId ? Promise.resolve([]) : this.fetchTogetherRows(viewerId, targetId),
      this.fetchSocle(targetId),
    ]);
    // « Vous deux » ne dépend jamais de l'autorisation de stats — seulement du blocage
    // (spec §3.2 : ce sont AUSSI les matchs du lecteur, il n'a besoin de la permission de
    // personne pour s'en souvenir).
    const together = blocked ? null : buildTogetherSummary(togetherRows);

    const allowed = canViewStats({
      viewerId, targetId, visibility: target.statsVisibility,
      blockedEitherWay: blocked,
      areConfirmedFriends: friendship?.status === 'ACCEPTED',
      sharesActiveClub: sharedClubs.length > 0,
    });

    const header: PlayerProfileHeader = {
      userId: target.id, firstName: target.firstName, lastName: target.lastName, pseudo: target.pseudo,
      avatarUrl: target.avatarUrl, level, sharedClubs,
      playingSide: target.playingSide, dominantHand: target.dominantHand,
      playingSince: socle.playingSince, totalMatches: socle.totalMatches,
      isMe: viewerId === targetId,
    };
    const canRequestStats = viewerId !== targetId && !blocked;
    // Le motif n'est calculé QUE sur un refus, et il décrit le réglage de la cible tel qu'il
    // s'applique au lecteur — jamais « pas de club commun » en creux : les deux formulations
    // disent la même chose, mais une seule reste vraie si la cible change de réglage.
    const statsClosedReason: StatsClosedReason | null = allowed
      ? null
      : blocked ? 'BLOCKED'
      : target.statsVisibility === 'FRIENDS' ? 'FRIENDS_ONLY'
      : target.statsVisibility === 'CLUB_MEMBERS' ? 'CLUB_MEMBERS_ONLY'
      : 'NOBODY';

    if (!allowed) {
      return { header, canViewStats: false, fftRanking: null, statsClosedReason, canRequestStats, matches: [], matchesTotal: 0, hasMoreMatches: false, together, levelPoints: [], stats: null };
    }

    // ⚠️ L'historique est lu en ENTIER, puis paginé en mémoire — il n'y a pas de `take`.
    // Le bilan (`stats`) porte sur tout ce qu'a joué la cible : le borner à la page rendrait
    // « 10 matchs » juste sous un en-tête qui en annonce 13, et le total du socle
    // (`fetchSocle`, un COUNT sans borne) contredirait le bilan affiché à côté de lui.
    // Une seule requête sert les deux usages, ce qui garantit qu'ils ne peuvent pas diverger.
    const rows = await prisma.matchPlayer.findMany({
      // ⚠️ `playerRecordWhere`, jamais un `where` recopié : c'est ce périmètre-là que la fiche
      // membre du back-office doit partager, sinon les deux écrans comptent deux totaux.
      where: playerRecordWhere(targetId),
      orderBy: { match: { playedAt: 'desc' } },
      select: {
        team: true,
        // Le rating de CETTE ligne, donc celui du sujet : il donne `levelDelta`.
        ratingBefore: true,
        ratingAfter: true,
        match: {
          select: {
            id: true, sets: true, playedAt: true, winningTeam: true,
            club: { select: { timezone: true } },
            players: {
              select: {
                userId: true, team: true, ratingBefore: true,
                user: { select: { firstName: true, lastName: true, pseudo: true } },
              },
            },
          },
        },
      },
    });

    // ⚠️ La mise en forme vit dans `playerRecord` : le back-office construit son bilan avec la
    // MÊME fonction, sur le même périmètre.
    const stats = aggregateFromRows(targetId, rows);

    // ⚠️ La recherche s'applique APRÈS l'agrégat et AVANT la pagination : le bilan reste celui
    // de tout l'historique (chercher un nom ne change pas les statistiques d'un joueur), et la
    // recherche voit tous les matchs, pas seulement les dix de la première page.
    const found = playerQuery
      ? rows.filter((r) => matchHasPlayer(
          r.match.players.map((p) => ({ userId: p.userId, firstName: p.user.firstName, lastName: p.user.lastName })),
          playerQuery,
          targetId,
        ))
      : rows;

    const hasMoreMatches = found.length > limit;
    const page = found.slice(0, limit);
    const matches: PlayerMatchSummary[] = page.map((r) => ({
      matchId: r.match.id,
      status: 'CONFIRMED',
      sets: r.match.sets as [number, number][],
      playedAt: r.match.playedAt.toISOString(),
      winningTeam: r.match.winningTeam,
      myTeam: r.team,
      // ⚠️ Arrondi à 2 décimales à l'ÉMISSION : la soustraction de deux flottants rend
      // 0.06000000000000005, qu'un `toFixed(2)` côté client afficherait bien mais qu'un test
      // d'égalité ne reconnaîtrait jamais.
      levelDelta: r.ratingAfter != null && r.ratingBefore != null
        ? Math.round((r.ratingAfter - r.ratingBefore) * 100) / 100
        : null,
      players: r.match.players.map((p) => ({
        userId: p.userId, team: p.team, firstName: p.user.firstName, lastName: p.user.lastName,
        pseudo: p.user.pseudo, isMe: p.userId === targetId, level: p.ratingBefore,
      })),
    }));

    const levelPoints = await this.fetchLevelPoints(targetId);
    const fftRanking = await fftRankingService.badgeFor(targetId);
    return { header, canViewStats: true, fftRanking, statsClosedReason: null, canRequestStats, matches, matchesTotal: found.length, hasMoreMatches, together, levelPoints, stats };
  }

  /** Toujours résout, jamais d'erreur exposée : self / bloqué → no-op silencieux (la route
   *  répond quand même { ok: true }, cf. spec « toujours un succès muet »). Le throttle 30 j
   *  par émetteur vit dans notifyStatsAccessRequested. */
  async requestStats(requesterId: string, targetId: string): Promise<void> {
    if (requesterId === targetId) return;
    if (await pairBlocked(requesterId, targetId)) return;
    await notifyStatsAccessRequested(requesterId, targetId);
  }
}
