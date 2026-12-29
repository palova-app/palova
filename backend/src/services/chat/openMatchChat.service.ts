import path from 'path';
import fs from 'fs';
import { prisma } from '../../db/prisma';
import { SSEService } from '../infra/sse.service';
import { notifyOpenMatchChatMessage } from '../../email/notifications';
import { ensureActiveMembership, resolveActiveClub } from '../club/membership';
import { assertRateLimit } from '../infra/rateLimit';
import { reencodeImage } from '../../utils/imagePipeline';
import { OPEN_MATCH_CHAT_DIR } from '../../utils/uploads';
import { groupReactions, normalizeEmoji, type ReactionDTO } from './chatReactions';
import type { InboxThreadDTO } from './inbox.types';

const MAX_BODY = 2000;

export interface ChatMessageDTO {
  id: string;
  author: { userId: string; firstName: string; lastName: string; avatarUrl: string | null; pseudo: string | null };
  body: string;
  imageUrl: string | null;
  createdAt: string;
  deleted: boolean;
  edited: boolean;
  reactions: ReactionDTO[];
}

interface ChatContext {
  clubId: string;
  isParticipant: boolean;
  isOrganizer: boolean;
  /** Les joueurs de la partie — la moitié de l'audience du fil (l'autre : ses auteurs). */
  participantIds: string[];
  /** Le fil accepte-t-il encore des messages ? Faux dès que la partie n'est plus vivante. */
  canWrite: boolean;
  resourceName: string;
  startTime: string;
  timezone: string;
}

/** Lire un fil et y écrire ne demandent pas la même chose — cf. assertChatAccess. */
type ChatMode = 'read' | 'write';

export interface ChatThreadDTO {
  messages: ChatMessageDTO[];
  canWrite: boolean;
  /** Peut retirer le message d'un AUTRE : organisateur de la partie ou staff du club. */
  canModerate: boolean;
  /**
   * Jusqu'où TOUS les autres ont lu — le ✓✓ du fil. `null` dès qu'il en reste un qui n'a rien
   * lu (ou qu'il n'y a personne d'autre) : dans un fil à plusieurs, « lu » ne peut vouloir
   * dire que « lu PAR TOUS », sinon la coche promet une lecture qui n'a pas eu lieu.
   */
  othersLastReadAt: string | null;
  resourceName: string;
  startTime: string;
  timezone: string;
}

type MsgRow = {
  id: string; body: string; imageUrl?: string | null; createdAt: Date; editedAt?: Date | null; deletedAt: Date | null;
  user: { id: string; firstName: string; lastName: string; avatarUrl: string | null; pseudo: string | null };
  /** Absentes des lectures qui n'en ont pas besoin (écho d'un envoi) : le fil rend alors []. */
  reactions?: { emoji: string; userId: string }[];
};

function toDTO(m: MsgRow): ChatMessageDTO {
  const deleted = m.deletedAt != null;
  return {
    id: m.id,
    author: { userId: m.user.id, firstName: m.user.firstName, lastName: m.user.lastName, avatarUrl: m.user.avatarUrl, pseudo: m.user.pseudo },
    body: deleted ? '' : m.body,
    imageUrl: deleted ? null : (m.imageUrl ?? null),
    createdAt: m.createdAt.toISOString(),
    deleted,
    edited: !deleted && m.editedAt != null,
    reactions: deleted ? [] : groupReactions(m.reactions ?? []),
  };
}

// Nom de fichier opaque sous OPEN_MATCH_CHAT_DIR/<reservationId>/ — même pattern que
// groupChat.service (reencodeImage + horodatage+aléatoire, jamais le nom d'origine).
const IMAGE_PATH_RE = /^[A-Za-z0-9-]+\/[A-Za-z0-9.-]+$/;

export class OpenMatchChatService {
  /** A-t-il déjà écrit dans ce fil ? (droit de relecture d'un fil archivé) */
  private async hasWrittenIn(reservationId: string, userId: string): Promise<boolean> {
    const row = await prisma.openMatchMessage.findFirst({
      where: { reservationId, userId },
      select: { id: true },
    });
    return !!row;
  }

  /** Accès au chat : adhésion ACTIVE (créée à la volée, refus BLOCKED) + réservation de ce club.
   *
   *  Tant que la partie est VIVANTE (PUBLIC + CONFIRMED), le fil est ouvert à tout utilisateur
   *  connecté du club, en lecture comme en écriture — comportement historique.
   *
   *  ⚠️ Une partie annulée (ou repassée en privée) n'efface pas son fil : les messages restent
   *  en base et des notifications déjà parties y pointent — c'est même le moment où l'on a le
   *  plus besoin de le lire (« pourquoi c'est annulé ? »). Le fil devient donc ARCHIVÉ :
   *  - lecture réservée à ceux qu'on a notifiés (participants ∪ auteurs du fil, exactement
   *    l'ensemble de `notifyOpenMatchChatMessage`) — jamais tout le club, une partie redevenue
   *    privée ne doit pas s'ouvrir à des tiers ;
   *  - écriture refusée (MATCH_CHAT_CLOSED).
   *  ⚠️ AUCUNE garde de date : une partie passée reste pleinement écrivable, c'est le débrief
   *  d'après match que l'email de chat promet explicitement.
   *  ⚠️ `deleteMessage` ne passe PAS par ici (garde propre auteur/organisateur/staff) : la
   *  modération doit pouvoir purger le message signalé d'une partie annulée. */
  private async assertChatAccess(slug: string, reservationId: string, userId: string, mode: ChatMode = 'read'): Promise<ChatContext> {
    // Lire n'est pas adhérer : seul l'envoi d'un message crée l'adhésion (cf. membership.ts).
    const { id: clubId } = mode === 'write'
      ? await ensureActiveMembership(slug, userId)
      : await resolveActiveClub(slug, userId);

    const resa = await prisma.reservation.findUnique({
      where: { id: reservationId },
      select: {
        visibility: true, status: true, startTime: true,
        resource: { select: { clubId: true, name: true, club: { select: { timezone: true } } } },
        participants: { select: { userId: true, isOrganizer: true } },
      },
    });
    if (!resa || resa.resource.clubId !== clubId) throw new Error('RESERVATION_NOT_FOUND');

    const part = resa.participants.find((p) => p.userId === userId);
    const live = resa.visibility === 'PUBLIC' && resa.status === 'CONFIRMED';

    if (!live) {
      // Étranger au fil d'abord (il ignore jusqu'à son existence), ayant droit ensuite.
      if (!part && !(await this.hasWrittenIn(reservationId, userId))) throw new Error('MATCH_NOT_JOINABLE');
      if (mode === 'write') throw new Error('MATCH_CHAT_CLOSED');
    }

    return {
      clubId, isParticipant: !!part, isOrganizer: !!part?.isOrganizer, canWrite: live,
      participantIds: resa.participants.map((p) => p.userId),
      resourceName: resa.resource.name,
      startTime: resa.startTime.toISOString(),
      timezone: resa.resource.club.timezone,
    };
  }

  /** Variante publique de la garde d'accès, pour la route SSE (lève si pas d'accès en LECTURE
   *  — un fil archivé continue de diffuser, ne serait-ce que les suppressions de modération). */
  async assertChatAccessPublic(slug: string, reservationId: string, userId: string): Promise<void> {
    await this.assertChatAccess(slug, reservationId, userId);
  }

  /** Fil chronologique (messages supprimés en pierre tombale) + droit d'écriture, que le
   *  client doit connaître AVANT de proposer un champ de saisie. */
  async listMessages(slug: string, reservationId: string, userId: string): Promise<ChatThreadDTO> {
    const ctx = await this.assertChatAccess(slug, reservationId, userId);
    const rows = await prisma.openMatchMessage.findMany({
      where: { reservationId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true, body: true, imageUrl: true, createdAt: true, editedAt: true, deletedAt: true,
        user: { select: { id: true, firstName: true, lastName: true, avatarUrl: true, pseudo: true } },
        reactions: { orderBy: { createdAt: 'asc' }, select: { emoji: true, userId: true } },
      },
    });
    // L'organisateur peut déjà modérer, inutile d'interroger le staff. Sinon, un STAFF
    // OWNER/ADMIN du club le peut aussi (même hiérarchie que deleteMessage).
    const staff = ctx.isOrganizer ? null : await prisma.clubMember.findFirst({
      where: { userId, clubId: ctx.clubId, role: { in: ['OWNER', 'ADMIN'] } },
      select: { id: true },
    });
    return {
      messages: rows.map(toDTO),
      canWrite: ctx.canWrite,
      canModerate: ctx.isOrganizer || !!staff,
      // L'audience est EXACTEMENT celle qu'on notifie (participants ∪ auteurs du fil) : les
      // auteurs sortent des lignes déjà chargées, donc aucune requête de plus pour les avoir.
      othersLastReadAt: await this.othersLastReadAt(
        reservationId, userId, [...ctx.participantIds, ...rows.map((r) => r.user.id)],
      ),
      resourceName: ctx.resourceName,
      startTime: ctx.startTime,
      timezone: ctx.timezone,
    };
  }

  /**
   * Jusqu'où TOUS les autres ont lu, ou `null` s'il en reste un qui n'a pas ouvert le fil.
   *
   * ⚠️ Le MINIMUM, jamais le maximum : un maximum dirait « quelqu'un a lu », ce qui n'est pas
   * ce que la double coche promet. ⚠️ Un lecteur qui n'a AUCUNE ligne de curseur compte comme
   * n'ayant rien lu — c'est l'écrasante majorité des cas au premier message.
   */
  private async othersLastReadAt(reservationId: string, meId: string, audience: string[]): Promise<string | null> {
    const others = new Set(audience);
    others.delete(meId);
    if (others.size === 0) return null;
    const reads = await prisma.openMatchChatRead.findMany({
      where: { reservationId, userId: { in: [...others] } },
      select: { lastReadAt: true },
    });
    if (reads.length < others.size) return null;
    return reads.reduce((min, r) => (r.lastReadAt < min ? r.lastReadAt : min), reads[0].lastReadAt).toISOString();
  }

  /** Poste un message : valide, crée, diffuse en SSE, notifie les absents (best-effort). */
  async postMessage(slug: string, reservationId: string, userId: string, rawBody: string): Promise<ChatMessageDTO> {
    await this.assertChatAccess(slug, reservationId, userId, 'write');
    await assertRateLimit('match:post', userId, 12, 60);
    const body = (rawBody ?? '').trim();
    if (!body || body.length > MAX_BODY) throw new Error('VALIDATION_ERROR');

    const created = await prisma.openMatchMessage.create({
      data: { reservationId, userId, body },
      select: {
        id: true, body: true, imageUrl: true, createdAt: true, editedAt: true, deletedAt: true,
        user: { select: { id: true, firstName: true, lastName: true, avatarUrl: true, pseudo: true } },
      },
    });
    const dto = toDTO(created);
    SSEService.getInstance().broadcastMatch(reservationId, { type: 'chat_message', message: dto });
    try { await notifyOpenMatchChatMessage(reservationId, created.id, userId); }
    catch (err) { console.error('[openMatchChat] notification échouée', err); }
    return dto;
  }

  /** Poste une photo (légende optionnelle, contrairement à postMessage) : ré-encode (EXIF/GPS
   *  retirés), écrit sous OPEN_MATCH_CHAT_DIR/<reservationId>/, crée, diffuse, notifie. Rate-limit
   *  dédié (match:image) en plus de match:post — même défense à deux niveaux que groupChat. */
  async postImageMessage(slug: string, reservationId: string, userId: string, file: { buffer: Buffer; mimetype: string }, caption: string): Promise<ChatMessageDTO> {
    await this.assertChatAccess(slug, reservationId, userId, 'write');
    await assertRateLimit('match:post', userId, 12, 60);
    await assertRateLimit('match:image', userId, 20, 3600);
    const { buffer: processed, ext } = await reencodeImage(file.buffer);
    const relPath = `${reservationId}/${Date.now()}-${Math.round(Math.random() * 1e9)}.${ext}`;
    const absPath = path.join(OPEN_MATCH_CHAT_DIR, relPath);
    await fs.promises.mkdir(path.dirname(absPath), { recursive: true });
    await fs.promises.writeFile(absPath, processed);
    try {
      const created = await prisma.openMatchMessage.create({
        data: { reservationId, userId, body: (caption ?? '').trim().slice(0, MAX_BODY), imageUrl: relPath },
        select: {
          id: true, body: true, imageUrl: true, createdAt: true, editedAt: true, deletedAt: true,
          user: { select: { id: true, firstName: true, lastName: true, avatarUrl: true, pseudo: true } },
        },
      });
      const dto = toDTO(created);
      SSEService.getInstance().broadcastMatch(reservationId, { type: 'chat_message', message: dto });
      try { await notifyOpenMatchChatMessage(reservationId, created.id, userId); }
      catch (err) { console.error('[openMatchChat] notification échouée', err); }
      return dto;
    } catch (e) {
      await fs.promises.unlink(absPath).catch(() => {});
      throw e;
    }
  }

  /** Chemin absolu + mime d'une photo de message, pour la route GET streamée (garde d'accès
   *  revérifiée, comme groupChat.imagePathFor). Anti-traversée sur imageUrl avant path.join. */
  async imagePathFor(slug: string, reservationId: string, userId: string, messageId: string): Promise<{ absPath: string; mime: string }> {
    await this.assertChatAccess(slug, reservationId, userId);
    const msg = await prisma.openMatchMessage.findUnique({
      where: { id: messageId },
      select: { reservationId: true, imageUrl: true, deletedAt: true },
    });
    if (!msg || msg.reservationId !== reservationId || msg.deletedAt || !msg.imageUrl) throw new Error('MESSAGE_NOT_FOUND');
    if (!IMAGE_PATH_RE.test(msg.imageUrl)) throw new Error('MESSAGE_NOT_FOUND');
    const ext = msg.imageUrl.split('.').pop()!.toLowerCase();
    const mime = ext === 'jpg' ? 'image/jpeg' : ext === 'png' ? 'image/png' : 'image/webp';
    return { absPath: path.join(OPEN_MATCH_CHAT_DIR, msg.imageUrl), mime };
  }

  /** Suppression best-effort du fichier photo (confidentialité) — jamais bloquant. */
  private unlinkImage(relPath: string): void {
    if (!IMAGE_PATH_RE.test(relPath)) return;
    fs.promises.unlink(path.join(OPEN_MATCH_CHAT_DIR, relPath)).catch(() => {});
  }

  /** Modifie un message : AUTEUR SEUL (pas de modération sur l'édition, contrairement à la
   *  suppression). Message vivant de cette résa, sinon MESSAGE_NOT_FOUND. */
  async editMessage(slug: string, reservationId: string, userId: string, messageId: string, rawBody: string): Promise<ChatMessageDTO> {
    await this.assertChatAccess(slug, reservationId, userId, 'write');
    // Chaque enregistrement rediffuse le message en SSE à tous les lecteurs du fil : sans
    // frein, une boucle de modifications les martèle. Bucket PROPRE (jamais 'match:post') —
    // corriger une faute ne doit pas consommer le droit d'envoyer un message, ni l'inverse.
    await assertRateLimit('match:edit', userId, 20, 60);
    const body = (rawBody ?? '').trim();
    if (!body || body.length > MAX_BODY) throw new Error('VALIDATION_ERROR');

    const msg = await prisma.openMatchMessage.findUnique({
      where: { id: messageId },
      select: { id: true, reservationId: true, userId: true, deletedAt: true },
    });
    if (!msg || msg.reservationId !== reservationId || msg.deletedAt) throw new Error('MESSAGE_NOT_FOUND');
    if (msg.userId !== userId) throw new Error('NOT_ALLOWED');

    const updated = await prisma.openMatchMessage.update({
      where: { id: messageId },
      data: { body, editedAt: new Date() },
      select: {
        id: true, body: true, imageUrl: true, createdAt: true, editedAt: true, deletedAt: true,
        user: { select: { id: true, firstName: true, lastName: true, avatarUrl: true, pseudo: true } },
      },
    });
    const dto = toDTO(updated);
    SSEService.getInstance().broadcastMatch(reservationId, { type: 'chat_message', message: dto });
    return dto;
  }

  /** Marque lus les messages de chat de cette partie pour l'utilisateur (notifications serveur). */
  /** Le `where` des non-lus d'UN fil. ⚠️ L'auteur d'un message de partie est `userId`, pas
   *  `authorId` (contrairement au groupe) : ne pas recopier ce miroir à l'aveugle. */
  private unreadWhere(reservationId: string, lastReadAt: Date | null) {
    return { reservationId, ...(lastReadAt ? { createdAt: { gt: lastReadAt } } : {}) };
  }

  /** Avance le curseur de lecture ET éteint la cloche du fil (cf. groupChat.markRead : les deux
   *  gestes ensemble, toujours). Upsert : la ligne naît au présent à la première lecture. */
  async markRead(reservationId: string, userId: string): Promise<{ lastReadAt: string }> {
    const now = new Date();
    await prisma.openMatchChatRead.upsert({
      where: { reservationId_userId: { reservationId, userId } },
      create: { reservationId, userId, lastReadAt: now },
      update: { lastReadAt: now },
    });
    await prisma.notification.updateMany({
      where: {
        userId, type: 'open_match.message', readAt: null,
        data: { path: ['matchId'], equals: reservationId },
      } as any,
      data: { readAt: now },
    });
    return { lastReadAt: now.toISOString() };
  }

  /** Total des non-lus de tous les fils de partie du lecteur, en NOMBRE CONSTANT de requêtes (2).
   *
   *  ⚠️ Remplace l'ancien comptage par notifications (filtré sur la portée de `/parties`) :
   *  le fil non listé se lit désormais dans la boîte de réception, il n'a plus besoin de rester
   *  compté séparément — deux réponses à « combien de non-lus » seraient deux calculs jumeaux. */
  async countUnread(userId: string): Promise<number> {
    const cursors = await prisma.openMatchChatRead.findMany({
      where: { userId },
      select: { reservationId: true, lastReadAt: true },
    });
    if (cursors.length === 0) return 0;
    return prisma.openMatchMessage.count({
      where: {
        deletedAt: null,
        userId: { not: userId },
        OR: cursors.map((c) => this.unreadWhere(c.reservationId, c.lastReadAt)),
      },
    });
  }

  /** Les fils de partie du lecteur, pour la boîte de réception : ceux où il est participant OU
   *  auteur, et qui portent au moins un message.
   *
   *  ⚠️ Les fils ARCHIVÉS (partie annulée ou redevenue privée) restent listés : c'est leur
   *  SEULE porte, `/parties` ne les montre plus une fois la partie sortie de la liste. */
  async listInboxThreads(userId: string): Promise<InboxThreadDTO[]> {
    const rows = await prisma.reservation.findMany({
      where: {
        openMatchMessages: { some: {} },
        OR: [{ participants: { some: { userId } } }, { openMatchMessages: { some: { userId } } }],
      },
      select: {
        id: true, startTime: true, status: true, visibility: true,
        resource: { select: { name: true, club: { select: { slug: true, name: true, accentColor: true } } } },
        openMatchMessages: {
          orderBy: { createdAt: 'desc' }, take: 1,
          select: { body: true, imageUrl: true, userId: true, deletedAt: true, createdAt: true },
        },
      },
    });
    if (rows.length === 0) return [];
    const cursors = await prisma.openMatchChatRead.findMany({
      where: { userId, reservationId: { in: rows.map((r) => r.id) } },
      select: { reservationId: true, lastReadAt: true },
    });
    const cursorOf = new Map(cursors.map((c) => [c.reservationId, c.lastReadAt]));
    const counts = await prisma.openMatchMessage.groupBy({
      by: ['reservationId'],
      where: {
        deletedAt: null, userId: { not: userId },
        OR: rows.map((r) => this.unreadWhere(r.id, cursorOf.get(r.id) ?? null)),
      },
      _count: { _all: true },
    });
    const unreadOf = new Map(counts.map((c) => [c.reservationId, c._count._all]));
    return rows.map((r) => {
      const last = r.openMatchMessages[0];
      const cancelled = r.status === 'CANCELLED';
      const archived = cancelled || r.visibility !== 'PUBLIC' || r.status !== 'CONFIRMED';
      return {
        kind: 'match' as const,
        id: r.id,
        club: r.resource.club,
        title: r.resource.name,
        avatar: null,
        lastMessage: {
          body: last.deletedAt ? '' : last.body,
          hasImage: !last.deletedAt && !!last.imageUrl,
          mine: last.userId === userId,
          deleted: last.deletedAt != null,
        },
        lastMessageAt: last.createdAt.toISOString(),
        unreadCount: unreadOf.get(r.id) ?? 0,
        state: archived ? ('closed' as const) : ('open' as const),
        stateLabel: cancelled ? 'Partie annulée' : archived ? 'Partie privée' : null,
      };
    });
  }

  /** Supprime un message : auteur, organisateur de la partie, ou staff OWNER/ADMIN du club.
   *  N'exige PAS d'être participant/intéressé (un modérateur du club peut agir). */
  async deleteMessage(slug: string, reservationId: string, userId: string, messageId: string): Promise<ChatMessageDTO> {
    const club = await prisma.club.findUnique({ where: { slug }, select: { id: true, status: true } });
    if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');

    const resa = await prisma.reservation.findUnique({
      where: { id: reservationId },
      select: {
        resource: { select: { clubId: true } },
        participants: { select: { userId: true, isOrganizer: true } },
      },
    });
    if (!resa || resa.resource.clubId !== club.id) throw new Error('RESERVATION_NOT_FOUND');

    const msg = await prisma.openMatchMessage.findUnique({
      where: { id: messageId },
      select: {
        id: true, reservationId: true, userId: true, body: true, imageUrl: true, createdAt: true, deletedAt: true,
        user: { select: { id: true, firstName: true, lastName: true, avatarUrl: true, pseudo: true } },
      },
    });
    if (!msg || msg.reservationId !== reservationId) throw new Error('MESSAGE_NOT_FOUND');

    const isAuthor = msg.userId === userId;
    const isOrganizer = resa.participants.some((p) => p.isOrganizer && p.userId === userId);
    let allowed = isAuthor || isOrganizer;
    if (!allowed) {
      const staff = await prisma.clubMember.findFirst({
        where: { userId, clubId: club.id, role: { in: ['OWNER', 'ADMIN'] } },
        select: { id: true },
      });
      allowed = !!staff;
    }
    if (!allowed) throw new Error('NOT_ALLOWED');

    if (msg.deletedAt) return toDTO(msg); // déjà supprimé : idempotent, pas de re-broadcast

    const updated = await prisma.openMatchMessage.update({
      where: { id: messageId },
      data: { deletedAt: new Date(), deletedById: userId },
      select: {
        id: true, body: true, imageUrl: true, createdAt: true, editedAt: true, deletedAt: true,
        user: { select: { id: true, firstName: true, lastName: true, avatarUrl: true, pseudo: true } },
      },
    });
    if (msg.imageUrl) this.unlinkImage(msg.imageUrl);
    const dto = toDTO(updated);
    SSEService.getInstance().broadcastMatch(reservationId, { type: 'chat_deleted', message: dto });
    return dto;
  }

  /** Le message existe-t-il, dans CE fil, et vivant ? (on ne réagit pas à une pierre tombale) */
  private async assertLiveMessage(reservationId: string, messageId: string): Promise<void> {
    const msg = await prisma.openMatchMessage.findUnique({
      where: { id: messageId },
      select: { reservationId: true, deletedAt: true },
    });
    if (!msg || msg.reservationId !== reservationId || msg.deletedAt) throw new Error('MESSAGE_NOT_FOUND');
  }

  private async reactionsOf(messageId: string): Promise<ReactionDTO[]> {
    const rows = await prisma.messageReaction.findMany({
      where: { openMatchMessageId: messageId },
      orderBy: { createdAt: 'asc' },
      select: { emoji: true, userId: true },
    });
    return groupReactions(rows);
  }

  private async broadcastReactions(reservationId: string, messageId: string): Promise<ReactionDTO[]> {
    const reactions = await this.reactionsOf(messageId);
    SSEService.getInstance().broadcastMatch(reservationId, { type: 'chat_reaction', messageId, reactions });
    return reactions;
  }

  /**
   * Pose une réaction (idempotent) et renvoie l'état COMPLET des réactions du message.
   *
   * ⚠️ Réagir est une ÉCRITURE (`mode: 'write'`) : sur un fil archivé — partie annulée ou
   * redevenue privée — c'est donc refusé, exactement comme écrire. Laisser passer une réaction
   * là où le message est refusé donnerait un fil à moitié vivant, que rien n'expliquerait.
   */
  async addReaction(slug: string, reservationId: string, userId: string, messageId: string, emoji: string): Promise<ReactionDTO[]> {
    await this.assertChatAccess(slug, reservationId, userId, 'write');
    const e = normalizeEmoji(emoji);
    await this.assertLiveMessage(reservationId, messageId);
    await assertRateLimit('match:react', userId, 60, 60);
    try { await prisma.messageReaction.create({ data: { openMatchMessageId: messageId, userId, emoji: e } }); }
    catch (err) { if ((err as { code?: string })?.code !== 'P2002') throw err; }
    return this.broadcastReactions(reservationId, messageId);
  }

  /** Retire une réaction (idempotent) et renvoie l'état complet. */
  async removeReaction(slug: string, reservationId: string, userId: string, messageId: string, emoji: string): Promise<ReactionDTO[]> {
    await this.assertChatAccess(slug, reservationId, userId, 'write');
    await this.assertLiveMessage(reservationId, messageId);
    await prisma.messageReaction.deleteMany({
      where: { openMatchMessageId: messageId, userId, emoji: (emoji ?? '').trim() },
    });
    return this.broadcastReactions(reservationId, messageId);
  }
}
