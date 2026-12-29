import { prisma } from '../../db/prisma';
import { dispatch } from '../../services/notification/dispatcher';
import { clubAppUrl } from '../links';

// Notif « X vous suit » (in-app + push, pas d'email). Best-effort.
// Coalescing : on saute si une notif follow.new non lue du même suiveur existe déjà pour ce destinataire.
export async function notifyNewFollower(followerId: string, targetUserId: string, clubId: string): Promise<void> {
  const follower = await prisma.user.findUnique({ where: { id: followerId }, select: { firstName: true, lastName: true } });
  if (!follower) return;
  const already = await prisma.notification.findFirst({
    where: { userId: targetUserId, type: 'follow.new', readAt: null, data: { path: ['followerId'], equals: followerId } },
    select: { id: true },
  });
  if (already) return;
  const name = `${follower.firstName} ${follower.lastName}`.trim();
  await dispatch({
    userId: targetUserId,
    clubId,
    category: 'SOCIAL',
    type: 'follow.new',
    title: `${name} vous a ajouté en favori`,
    body: `${name} vous a ajouté à ses favoris. Ajoutez-le en retour pour vous retrouver plus vite.`,
    url: '/me/friends?tab=followers',
    data: { followerId },
    email: null,
  });
}

export const STATS_REQUEST_THROTTLE_DAYS = 30;

/** Notifie la cible qu'un joueur veut voir ses stats. Throttle 30 j PAR ÉMETTEUR (relit les
 *  notifs existantes, comme notifyFriendRequest) : silencieux au-delà, jamais d'erreur — le
 *  visiteur reçoit toujours un succès muet côté route, cf. playerProfile.service.ts. */
/**
 * Prévient un joueur que son niveau vient d'être corrigé à la main par un club.
 * ⚠️ Le niveau est GLOBAL : la correction le suit partout, pas seulement dans ce club. Il doit
 * donc le savoir — l'audit (`PlayerRatingAdjustment`) existait déjà, mais n'était lisible que
 * côté admin, c'est-à-dire par tout le monde SAUF l'intéressé.
 * ⚠️ Cloche seulement : c'est une information sur son profil, pas une action à mener. Le motif
 * du club est repris tel quel quand il y en a un — c'est ce qui rend la correction acceptable.
 */
export async function notifyLevelAdjusted(
  userId: string, clubId: string, sportKey: string, newLevel: number, reason?: string | null,
): Promise<void> {
  const club = await prisma.club.findUnique({ where: { id: clubId }, select: { name: true, slug: true } });
  if (!club) return;
  const niveau = newLevel.toFixed(1).replace('.', ',');
  await dispatch({
    userId,
    clubId,
    category: 'MY_MATCHES',
    type: 'level.adjusted',
    title: 'Votre niveau a été ajusté',
    body: reason
      ? `${club.name} a fixé votre niveau ${sportKey} à ${niveau} — motif : ${reason}`
      : `${club.name} a fixé votre niveau ${sportKey} à ${niveau}.`,
    url: clubAppUrl(club.slug, '/me/profile?tab=niveau'),
    data: { clubId, sportKey, newLevel },
    email: null,
  });
}

export async function notifyStatsAccessRequested(requesterId: string, targetId: string): Promise<void> {
  const requester = await prisma.user.findUnique({ where: { id: requesterId }, select: { firstName: true, lastName: true } });
  if (!requester) return;
  const cutoff = new Date(Date.now() - STATS_REQUEST_THROTTLE_DAYS * 86_400_000);
  const recent = await prisma.notification.findFirst({
    where: {
      userId: targetId, type: 'stats.access_requested', createdAt: { gt: cutoff },
      data: { path: ['requesterId'], equals: requesterId },
    },
    select: { id: true },
  });
  if (recent) return;
  const name = `${requester.firstName} ${requester.lastName}`.trim();
  await dispatch({
    userId: targetId,
    clubId: null,
    category: 'SOCIAL',
    type: 'stats.access_requested',
    title: `${name} aimerait voir vos statistiques`,
    body: `${name} a demandé à voir vos statistiques et votre historique de matchs. Ouvrez votre réglage de confidentialité pour choisir qui peut les voir.`,
    url: '/me/profile?tab=confidentialite',
    data: { requesterId },
    email: null,
  });
}

export async function notifyFriendRequest(requesterId: string, targetId: string, clubId: string): Promise<void> {
  const requester = await prisma.user.findUnique({ where: { id: requesterId }, select: { firstName: true, lastName: true } });
  if (!requester) return;
  const already = await prisma.notification.findFirst({
    where: { userId: targetId, type: 'friend.request', readAt: null, data: { path: ['requesterId'], equals: requesterId } },
    select: { id: true },
  });
  if (already) return;
  const name = `${requester.firstName} ${requester.lastName}`.trim();
  await dispatch({
    userId: targetId,
    clubId,
    category: 'SOCIAL',
    type: 'friend.request',
    title: `${name} veut vous ajouter en ami`,
    body: `${name} vous a envoyé une demande d'ami. Ouvrez « Mes amis » pour l'accepter.`,
    url: '/me/friends?tab=demandes',
    data: { requesterId },
    email: null,
  });
}

export async function notifyFriendAccepted(accepterId: string, requesterId: string, clubId: string): Promise<void> {
  const accepter = await prisma.user.findUnique({ where: { id: accepterId }, select: { firstName: true, lastName: true } });
  if (!accepter) return;
  const name = `${accepter.firstName} ${accepter.lastName}`.trim();
  await dispatch({
    userId: requesterId,
    clubId,
    category: 'SOCIAL',
    type: 'friend.accepted',
    title: `${name} a accepté votre demande`,
    body: `Vous êtes désormais amis avec ${name}.`,
    url: '/me/friends',
    data: { accepterId },
    email: null,
  });
}
