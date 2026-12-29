import { prisma } from '../../db/prisma';
import { dispatch } from '../../services/notification/dispatcher';
import { clubAppUrl } from '../links';
import { renderClubEmail, brandFromClub } from '../registry';
import { emailTemplates } from '../../services/club/emailTemplate.service';
import { SSEService } from '../../services/infra/sse.service';
import { EMAIL_CLUB_SELECT, MATCH_SPORT_SELECT, fullName, reservationUrl, terrainLabel } from './shared';

/**
 * Qui, parmi ces destinataires, traîne DÉJÀ une notification non lue sur ce fil ?
 *
 * Sert à coalescer email et push : la personne a déjà été prévenue et n'a pas encore lu —
 * la prévenir à nouveau ne lui apprend rien et lui coûte une sonnerie de plus. Une seule
 * requête groupée, jamais une par destinataire.
 *
 * ⚠️ Ne coalescer QUE email et push, jamais l'in-app : `unreadCount` (badge de l'onglet
 * « Parties ») et le compteur de la cloche comptent les NOTIFICATIONS, une par message.
 */
export async function alreadyPendingFor(
  userIds: string[],
  type: string,
  dataKey: string,
  dataValue: string,
): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  try {
    const rows = await prisma.notification.findMany({
      where: {
        userId: { in: userIds },
        type,
        readAt: null,
        data: { path: [dataKey], equals: dataValue },
      },
      select: { userId: true },
      distinct: ['userId'],
    });
    return new Set(rows.map((r) => r.userId));
  } catch {
    // Best-effort : au pire on notifie comme avant (bruyant), jamais on ne perd un message.
    return new Set();
  }
}

/** Plafond de canaux d'un destinataire déjà prévenu : cloche seule. */
export const BELL_ONLY = { email: false, push: false } as const;

/**
 * Notifie les membres du chat (participants + auteurs de messages) ABSENTS du fil qu'un
 * message a été posté (in-app + push + email). Exclut l'auteur et les connectés au flux SSE.
 *
 * Une notif in-app PAR message (le compteur de non-lus en dépend), mais email et push
 * COALESCÉS par fil : tant qu'un message précédent n'est pas lu, les suivants n'allument que
 * la cloche. Sans ça, une partie à 4 qui échange 20 messages envoyait 60 emails et 60 push —
 * et un groupe de tournoi à 32 inscrits, des centaines, contre un plafond d'envoi de 100/jour.
 */
export async function notifyOpenMatchChatMessage(reservationId: string, messageId: string, authorUserId: string): Promise<void> {
  const resa = await prisma.reservation.findUnique({
    where: { id: reservationId },
    include: {
      resource: { select: { name: true, ...MATCH_SPORT_SELECT, club: { select: EMAIL_CLUB_SELECT } } },
      participants: { select: { userId: true } },
      openMatchMessages: { where: { id: messageId }, select: { id: true, body: true, user: { select: { firstName: true, lastName: true } } } },
    },
  });
  if (!resa) return;
  const msg = resa.openMatchMessages[0];
  if (!msg) return;

  // Destinataires = participants ∪ personnes ayant déjà écrit dans ce chat.
  const chatters = await prisma.openMatchMessage.findMany({
    where: { reservationId },
    distinct: ['userId'],
    select: { userId: true },
  });
  const connected = await SSEService.getInstance().watchingUserIds('match', reservationId);

  const recipients = new Set<string>();
  for (const p of resa.participants) recipients.add(p.userId);
  for (const c of chatters) recipients.add(c.userId);
  recipients.delete(authorUserId);
  for (const u of connected) recipients.delete(u);
  if (recipients.size === 0) return;

  const users = await prisma.user.findMany({
    where: { id: { in: [...recipients] } },
    select: { id: true, email: true, firstName: true },
  });

  const club = resa.resource.club;
  // ⚠️ La PARTIE, jamais la liste : `/parties` ne montre que les parties ouvertes À VENIR.
  // Un message reçu sur une partie déjà jouée (le cas courant : on débriefe après) devenait
  // introuvable — la liste répond « Aucune partie ouverte », et la carte d'agenda cache
  // « Discuter » dès que la partie est passée. Même lien dans l'email.
  // ⚠️ Le chat existe AUSSI sur une résa privée (feuille ouverte depuis Mon agenda), que
  // `/parties/:id` refuse : d'où le passage par `reservationUrl`, qui la renvoie à l'agenda.
  const url = reservationUrl(club.slug, reservationId, {
    visibility: resa.visibility,
    sportKey: resa.resource.clubSport?.sport.key,
  });
  const authorName = fullName(msg.user);
  const snippet = msg.body.length > 140 ? `${msg.body.slice(0, 140)}…` : msg.body;
  const brand = brandFromClub(club);
  const override = await emailTemplates.getOverride(club.id, 'open_match.message');
  const pending = await alreadyPendingFor(users.map((u) => u.id), 'open_match.message', 'matchId', reservationId);

  for (const u of users) {
    const mail = renderClubEmail('open_match.message', {
      prenom: u.firstName,
      auteur: authorName,
      message: snippet,
      terrain: resa.resource.name,
      terrain_label: terrainLabel(resa.resource),
      club: club.name,
      lien: url,
    }, brand, override);
    await dispatch({
      userId: u.id, clubId: club.id, category: 'OPEN_MATCH_CHAT', type: 'open_match.message',
      title: `Nouveau message — ${resa.resource.name}`,
      body: `${authorName} : ${snippet}`,
      url, data: { matchId: reservationId },
      email: { to: u.email, subject: mail.subject, html: mail.html, text: mail.text },
      ...(pending.has(u.id) ? { allowChannels: { ...BELL_ONLY } } : {}),
    });
  }
}

/**
 * Notifie les membres du groupe de chat (tournoi/event) ABSENTS du fil qu'un message a été
 * posté (in-app + push + email). Exclut l'auteur et les connectés au flux SSE du groupe.
 * Un email + une notif PAR message (pas de coalescing) → le compteur de non-lus est exact.
 */
export async function notifyGroupChatMessage(
  kind: 'tournament' | 'event',
  objectId: string,
  messageId: string,
  authorUserId: string,
): Promise<void> {
  const chat = await prisma.groupChat.findUnique({
    where: kind === 'tournament' ? { tournamentId: objectId } : { eventId: objectId },
    select: {
      id: true,
      members: { select: { userId: true, mutedAt: true } },
      tournament: { select: { id: true, name: true, club: { select: EMAIL_CLUB_SELECT } } },
      event: { select: { id: true, name: true, club: { select: EMAIL_CLUB_SELECT } } },
    },
  });
  if (!chat) return;
  const activity = chat.tournament ?? chat.event;
  if (!activity) return;

  const msg = await prisma.groupChatMessage.findFirst({
    where: { id: messageId, groupChatId: chat.id },
    select: { body: true, author: { select: { firstName: true, lastName: true } } },
  });
  if (!msg) return;

  const connected = await SSEService.getInstance().watchingUserIds('groupChat', chat.id);
  const recipients = new Set<string>();
  // La sourdine coupe la sonnerie, pas le fil : on reste destinataire de la cloche.
  const muted = new Set(chat.members.filter((m) => m.mutedAt != null).map((m) => m.userId));
  for (const m of chat.members) recipients.add(m.userId);
  recipients.delete(authorUserId);
  for (const u of connected) recipients.delete(u);
  if (recipients.size === 0) return;

  const users = await prisma.user.findMany({
    where: { id: { in: [...recipients] } },
    select: { id: true, email: true, firstName: true },
  });

  const club = activity.club;
  const url = clubAppUrl(club.slug, kind === 'tournament' ? `/tournois/${objectId}` : `/events/${objectId}`);
  const authorName = fullName(msg.author);
  const snippet = msg.body.length > 140 ? `${msg.body.slice(0, 140)}…` : msg.body;
  const brand = brandFromClub(club);
  const override = await emailTemplates.getOverride(club.id, 'group_chat.message');
  // C'est ici que le volume était le plus fort : un groupe de tournoi porte tous les inscrits.
  const dataKey = kind === 'tournament' ? 'tournamentId' : 'eventId';
  const pending = await alreadyPendingFor(users.map((u) => u.id), 'group_chat.message', dataKey, objectId);

  for (const u of users) {
    const mail = renderClubEmail('group_chat.message', {
      prenom: u.firstName,
      auteur: authorName,
      message: snippet,
      objet: activity.name,
      club: club.name,
      lien: url,
    }, brand, override);
    await dispatch({
      userId: u.id, clubId: club.id, category: 'GROUP_CHAT', type: 'group_chat.message',
      title: `Nouveau message — ${activity.name}`,
      body: `${authorName} : ${snippet}`,
      url, data: { [dataKey]: objectId },
      email: { to: u.email, subject: mail.subject, html: mail.html, text: mail.text },
      ...(pending.has(u.id) || muted.has(u.id) ? { allowChannels: { ...BELL_ONLY } } : {}),
    });
  }
}

/**
 * Notifie le destinataire ABSENT du fil qu'un message privé est arrivé.
 * In-app + push À CHAQUE message ; EMAIL COALESCÉ par conversation (envoyé seulement
 * s'il n'existe pas déjà une notif dm.message non lue pour cette conversation).
 * Les compteurs de non-lus DM viennent de lastReadAt, PAS des notifications.
 */
export async function notifyDirectMessage(conversationId: string, messageId: string, authorUserId: string): Promise<void> {
  const conv = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: {
      clubId: true, userAId: true, userBId: true,
      messages: { where: { id: messageId }, select: { body: true, imageUrl: true, author: { select: { firstName: true, lastName: true } } } },
    },
  });
  const msg = conv?.messages[0];
  if (!conv || !msg) return;

  const recipientId = conv.userAId === authorUserId ? conv.userBId : conv.userAId;
  if ((await SSEService.getInstance().watchingUserIds('conversation', conversationId)).has(recipientId)) return;

  const recipient = await prisma.user.findUnique({
    where: { id: recipientId },
    select: { id: true, email: true, firstName: true, deletedAt: true },
  });
  if (!recipient || recipient.deletedAt) return;

  const authorName = fullName(msg.author);
  const raw = msg.body || (msg.imageUrl ? '📷 Photo' : '');
  const snippet = raw.length > 140 ? `${raw.slice(0, 140)}…` : raw;
  const url = `/me/messages?with=${authorUserId}`;

  // Email coalescé par conversation (5 messages en 2 min = 1 email).
  const already = await prisma.notification.findFirst({
    where: { userId: recipientId, type: 'dm.message', readAt: null, data: { path: ['conversationId'], equals: conversationId } },
    select: { id: true },
  });

  let email: { to: string; subject: string; html: string; text: string } | null = null;
  if (!already && conv.clubId && recipient.email) {
    const club = await prisma.club.findUnique({
      where: { id: conv.clubId },
      select: EMAIL_CLUB_SELECT,
    });
    if (club) {
      const override = await emailTemplates.getOverride(club.id, 'dm.message');
      const mail = renderClubEmail('dm.message', {
        prenom: recipient.firstName,
        auteur: authorName,
        message: snippet,
        club: club.name,
        lien: clubAppUrl(club.slug, `/me/messages?with=${authorUserId}`),
      }, brandFromClub(club), override);
      email = { to: recipient.email, subject: mail.subject, html: mail.html, text: mail.text };
    }
  }

  await dispatch({
    userId: recipientId, clubId: conv.clubId, category: 'DIRECT_MESSAGES', type: 'dm.message',
    title: `Message de ${authorName}`,
    body: snippet,
    url, data: { conversationId },
    email,
  });
}
