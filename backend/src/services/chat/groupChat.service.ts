import path from 'path';
import fs from 'fs';
import { ClubRole, Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { assertRateLimit } from '../infra/rateLimit';
import { reencodeImage } from '../../utils/imagePipeline';
import { SSEService } from '../infra/sse.service';
import { GROUP_CHAT_DIR } from '../../utils/uploads';
import { notifyGroupChatMessage } from '../../email/notifications';
import { occupiesSpotWhere } from '../tournament/registrationPayment';
import { groupReactions, normalizeEmoji, type ReactionDTO } from './chatReactions';
import type { InboxThreadDTO } from './inbox.types';
import { pairsVisible } from '../tournamentDraw/detailsVisibility';

export type GroupChatKind = 'tournament' | 'event';

export interface GroupChatMessageDTO {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatarUrl: string | null;
  body: string;
  imageUrl: string | null;
  createdAt: Date;
  editedAt: Date | null;
  deleted: boolean;
  reactions: ReactionDTO[];
}

export interface GroupChatMemberDTO {
  userId: string;
  name: string;
  avatarUrl: string | null;
  /** Hôte de l'épreuve : juge-arbitre d'un tournoi, organisateur d'un event. Le libellé est
   *  choisi par l'appelant d'après `kind` — le serveur ne renvoie que le drapeau. */
  isHost: boolean;
}

export type GroupChatView =
  | { exists: false }
  | {
      exists: true; id: string; closed: boolean; closedByName: string | null;
      messages: GroupChatMessageDTO[];
      members: GroupChatMemberDTO[];
      /** Le LECTEUR a-t-il mis ce groupe en sourdine ? (son réglage, pas celui du groupe) */
      muted: boolean;
      /**
       * Le lecteur ne peut pas écrire : le J/A cache les paires (jusqu'au jour J, ou toujours), et le groupe
       * n'est alors qu'un fil d'annonces (cf. `announceOnlyFor`). Toujours `false` pour l'hôte.
       */
      announceOnly: boolean;
      /**
       * Jusqu'où TOUS les autres membres ont lu — le ✓✓ du groupe. `null` dès qu'il en reste
       * un qui n'a rien lu : dans un fil à plusieurs, « lu » ne peut vouloir dire que « lu PAR
       * TOUS », sinon la coche promet une lecture qui n'a pas eu lieu.
       */
      othersLastReadAt: string | null;
    };

export class GroupChatService {
  private async assertOwnsObject(clubId: string, kind: GroupChatKind, objectId: string): Promise<void> {
    if (kind === 'tournament') {
      const t = await prisma.tournament.findFirst({ where: { id: objectId, clubId }, select: { id: true } });
      if (!t) throw new Error('TOURNAMENT_NOT_FOUND');
    } else {
      const e = await prisma.clubEvent.findFirst({ where: { id: objectId, clubId }, select: { id: true } });
      if (!e) throw new Error('EVENT_NOT_FOUND');
    }
  }

  private groupChatWhere(kind: GroupChatKind, objectId: string) {
    return kind === 'tournament' ? { tournamentId: objectId } : { eventId: objectId };
  }

  private objectModel(kind: GroupChatKind) {
    return kind === 'tournament' ? prisma.tournament : prisma.clubEvent;
  }

  /** J/A ou staff active/désactive. `false` après création ferme le groupe (jamais de réouverture). */
  async toggleEnabled(clubId: string, kind: GroupChatKind, objectId: string, actorUserId: string, enabled: boolean): Promise<void> {
    await this.assertOwnsObject(clubId, kind, objectId);
    await (this.objectModel(kind) as { update: (args: unknown) => Promise<unknown> }).update({ where: { id: objectId }, data: { groupChatEnabled: enabled } });
    if (enabled) return;
    const chat = await prisma.groupChat.findUnique({ where: this.groupChatWhere(kind, objectId), select: { id: true, closedAt: true } });
    if (chat && !chat.closedAt) {
      await prisma.groupChat.update({ where: { id: chat.id }, data: { closedAt: new Date(), closedById: actorUserId } });
    }
  }

  private toMessageDTO(m: {
    id: string; authorId: string; body: string; imageUrl: string | null; createdAt: Date; editedAt: Date | null; deletedAt: Date | null;
    author: { firstName: string; lastName: string; avatarUrl: string | null };
    /** Absentes des lectures qui n'en ont pas besoin (écho d'un envoi) : le fil rend alors []. */
    reactions?: { emoji: string; userId: string }[];
  }): GroupChatMessageDTO {
    return {
      id: m.id, authorId: m.authorId, authorName: `${m.author.firstName} ${m.author.lastName}`.trim(),
      authorAvatarUrl: m.author.avatarUrl, body: m.deletedAt ? '' : m.body, imageUrl: m.deletedAt ? null : m.imageUrl,
      createdAt: m.createdAt, editedAt: m.editedAt, deleted: m.deletedAt != null,
      reactions: m.deletedAt ? [] : groupReactions(m.reactions ?? []),
    };
  }

  /** Id de l'hôte désigné : J/A pour un tournoi, organisateur pour un event. null si aucun. */
  private async hostUserIdFor(kind: GroupChatKind, objectId: string): Promise<string | null> {
    if (kind === 'tournament') {
      const t = await prisma.tournament.findUnique({ where: { id: objectId }, select: { refereeUserId: true } });
      return t?.refereeUserId ?? null;
    }
    const e = await prisma.clubEvent.findUnique({ where: { id: objectId }, select: { organizerUserId: true } });
    return e?.organizerUserId ?? null;
  }

  /**
   * Le groupe d'un tournoi dont le J/A cache les paires (jusqu'au jour J, ou toujours) (`pairsVisible` à faux,
   * cf. `tournamentDraw/detailsVisibility.ts`) devient un fil d'ANNONCES : seul l'hôte y écrit,
   * et un inscrit n'y voit que l'hôte et lui-même parmi les membres. Sans ça, le groupe — ouvert
   * dès la clôture, avec tous les inscrits — publiait la liste que la page cache.
   *
   * ⚠️ On ne FERME pas le groupe : c'est le canal du J/A pour envoyer les convocations, et c'est
   * justement avant le jour J qu'il sert. Un event n'a pas ce réglage.
   */
  private async announceOnlyFor(kind: GroupChatKind, objectId: string, userId: string, hostUserId: string | null): Promise<boolean> {
    return (await this.announceStateFor(kind, objectId, userId, hostUserId)).announceOnly;
  }

  /**
   * Deux questions distinctes (2026-09-29) : ÉCRIRE (paires cachées **ou** fil d'annonces choisi
   * par le J/A, `groupChatAnnounceOnly`) et VOIR LES MEMBRES (paires cachées seulement — le fil
   * d'annonces choisi ne cache rien, la liste des paires est publique).
   */
  private async announceStateFor(kind: GroupChatKind, objectId: string, userId: string, hostUserId: string | null) {
    if (kind !== 'tournament' || userId === hostUserId) return { announceOnly: false, membersHidden: false };
    const t = await prisma.tournament.findUnique({
      where: { id: objectId }, select: { pairsVisibility: true, drawStatus: true, startTime: true, groupChatAnnounceOnly: true },
    });
    if (!t) return { announceOnly: false, membersHidden: false };
    const hidden = !pairsVisible(t, new Date());
    return { announceOnly: hidden || t.groupChatAnnounceOnly === true, membersHidden: hidden };
  }

  /** Garde d'ÉCRITURE du fil d'annonces : texte et photo passent tous deux par ici. */
  private async assertCanPost(kind: GroupChatKind, objectId: string, userId: string): Promise<void> {
    if (kind !== 'tournament') return;
    const hostUserId = await this.hostUserIdFor(kind, objectId);
    if (await this.announceOnlyFor(kind, objectId, userId, hostUserId)) throw new Error('GROUP_CHAT_ANNOUNCE_ONLY');
  }

  async getGroupChat(clubId: string, kind: GroupChatKind, objectId: string, userId: string): Promise<GroupChatView> {
    await this.assertOwnsObject(clubId, kind, objectId);
    const chat = await prisma.groupChat.findUnique({
      where: this.groupChatWhere(kind, objectId),
      select: { id: true, closedAt: true, closedById: true },
    });
    if (!chat) return { exists: false };
    const membership = await prisma.groupChatMember.findUnique({
      where: { groupChatId_userId: { groupChatId: chat.id, userId } },
      select: { id: true, mutedAt: true },
    });
    if (!membership) throw new Error('GROUP_CHAT_NOT_A_MEMBER');
    const rows = await prisma.groupChatMessage.findMany({
      where: { groupChatId: chat.id },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true, authorId: true, body: true, imageUrl: true, createdAt: true, editedAt: true, deletedAt: true,
        author: { select: { firstName: true, lastName: true, avatarUrl: true } },
        reactions: { orderBy: { createdAt: 'asc' }, select: { emoji: true, userId: true } },
      },
    });
    let closedByName: string | null = null;
    if (chat.closedById) {
      const u = await prisma.user.findUnique({ where: { id: chat.closedById }, select: { firstName: true, lastName: true } });
      closedByName = u ? `${u.firstName} ${u.lastName}`.trim() : null;
    }
    const hostUserId = await this.hostUserIdFor(kind, objectId);
    const { announceOnly, membersHidden } = await this.announceStateFor(kind, objectId, userId, hostUserId);
    const memberRows = await prisma.groupChatMember.findMany({
      where: { groupChatId: chat.id },
      select: { userId: true, lastReadAt: true, user: { select: { firstName: true, lastName: true, avatarUrl: true } } },
    });
    const members: GroupChatMemberDTO[] = memberRows
      // Paires cachées : le lecteur ne voit que l'hôte et lui-même (cf. `announceOnlyFor`).
      .filter((m) => !membersHidden || m.userId === hostUserId || m.userId === userId)
      .map((m) => ({
        userId: m.userId,
        name: `${m.user.firstName} ${m.user.lastName}`.trim(),
        avatarUrl: m.user.avatarUrl,
        isHost: m.userId === hostUserId,
      }))
      .sort((a, b) => Number(a.isHost) - Number(b.isHost));
    // ✓✓ : le MINIMUM des curseurs des AUTRES, jamais le maximum — un maximum dirait
    // « quelqu'un a lu », ce qui n'est pas ce que la double coche promet. Un membre sans
    // curseur (jamais ouvert le groupe) suffit à l'éteindre.
    const others = memberRows.filter((m) => m.userId !== userId);
    const othersLastReadAt = others.length === 0 || others.some((m) => !m.lastReadAt)
      ? null
      : others.reduce((min, m) => (m.lastReadAt! < min ? m.lastReadAt! : min), others[0].lastReadAt!).toISOString();
    return {
      exists: true, id: chat.id, closed: chat.closedAt != null, closedByName,
      messages: rows.map((r) => this.toMessageDTO(r)), members,
      muted: membership.mutedAt != null,
      othersLastReadAt,
      announceOnly,
    };
  }

  /** Le lecteur met (ou lève) la sourdine sur SON adhésion à ce groupe.
   *
   *  ⚠️ Sourdine, jamais « quitter » : un inscrit qui sortirait du groupe deviendrait
   *  injoignable par le juge-arbitre, et rien ne l'y remettrait. Coupe email et push,
   *  garde la cloche — convention des messageries, et le compteur de non-lus reste juste. */
  async setMuted(clubId: string, kind: GroupChatKind, objectId: string, userId: string, muted: boolean): Promise<{ muted: boolean }> {
    await this.assertOwnsObject(clubId, kind, objectId);
    const chat = await this.assertMember(kind, objectId, userId);
    await prisma.groupChatMember.update({
      where: { groupChatId_userId: { groupChatId: chat.id, userId } },
      data: { mutedAt: muted ? new Date() : null },
    });
    return { muted };
  }

  private readonly MAX_BODY = 2000;

  /** Charge le groupe + vérifie l'appartenance. Lève GROUP_CHAT_NOT_A_MEMBER / GROUP_CHAT_NOT_FOUND. */
  private async assertMember(kind: GroupChatKind, objectId: string, userId: string): Promise<{ id: string; closedAt: Date | null }> {
    const chat = await prisma.groupChat.findUnique({ where: this.groupChatWhere(kind, objectId), select: { id: true, closedAt: true } });
    if (!chat) throw new Error('GROUP_CHAT_NOT_FOUND');
    const membership = await prisma.groupChatMember.findUnique({ where: { groupChatId_userId: { groupChatId: chat.id, userId } }, select: { id: true } });
    if (!membership) throw new Error('GROUP_CHAT_NOT_A_MEMBER');
    return chat;
  }

  private broadcastNewMessage(groupChatId: string, dto: GroupChatMessageDTO) {
    SSEService.getInstance().broadcastGroupChat(groupChatId, { type: 'group_chat_message', message: dto });
  }

  /** Le `where` des non-lus d'UN fil. Miroir exact de `messaging.service.unreadWhere` : jamais
   *  ses propres messages, jamais les supprimés. */
  private unreadWhere(groupChatId: string, userId: string, lastReadAt: Date | null) {
    return {
      groupChatId,
      ...(lastReadAt ? { createdAt: { gt: lastReadAt } } : {}),
    };
  }

  /** Avance le curseur de lecture ET éteint la cloche du fil.
   *
   *  ⚠️ Les deux gestes ensemble, toujours : c'est ce que fait le DM depuis toujours
   *  (`messaging.service.markRead`). Avancer le curseur seul remplacerait un compteur faux par
   *  une cloche qui reste allumée sur des messages lus. */
  async markRead(kind: GroupChatKind, objectId: string, userId: string): Promise<{ lastReadAt: string }> {
    const chat = await this.assertMember(kind, objectId, userId);
    const now = new Date();
    await prisma.groupChatMember.update({
      where: { groupChatId_userId: { groupChatId: chat.id, userId } },
      data: { lastReadAt: now },
    });
    await prisma.notification.updateMany({
      where: {
        userId, type: 'group_chat.message', readAt: null,
        data: { path: [kind === 'tournament' ? 'tournamentId' : 'eventId'], equals: objectId },
      } as never,
      data: { readAt: now },
    });
    return { lastReadAt: now.toISOString() };
  }

  /** Total des non-lus de tous les groupes du lecteur, en NOMBRE CONSTANT de requêtes (2).
   *
   *  ⚠️ Jamais un `count` par groupe : ce total alimente la pastille 💬, que `ClubNav`
   *  rafraîchit à chaque navigation ET à chaque notification SSE. */
  async countUnread(userId: string): Promise<number> {
    const cursors = await prisma.groupChatMember.findMany({
      where: { userId },
      select: { groupChatId: true, lastReadAt: true },
    });
    if (cursors.length === 0) return 0;
    return prisma.groupChatMessage.count({
      where: {
        deletedAt: null,
        authorId: { not: userId },
        OR: cursors.map((c) => this.unreadWhere(c.groupChatId, userId, c.lastReadAt)),
      },
    });
  }

  /** Les fils de groupe du lecteur, pour la boîte de réception.
   *  ⚠️ Un fil SANS message n'entre pas dans la boîte (même règle que le DM). */
  async listInboxThreads(userId: string): Promise<InboxThreadDTO[]> {
    const CLUB = { slug: true, name: true, accentColor: true } as const;
    const rows = await prisma.groupChatMember.findMany({
      where: { userId },
      select: {
        lastReadAt: true,
        groupChat: {
          select: {
            id: true, closedAt: true, tournamentId: true, eventId: true,
            tournament: { select: { name: true, club: { select: CLUB } } },
            event: { select: { name: true, club: { select: CLUB } } },
            messages: {
              orderBy: { createdAt: 'desc' }, take: 1,
              select: { body: true, imageUrl: true, authorId: true, deletedAt: true, createdAt: true },
            },
          },
        },
      },
    });
    const live = rows.filter((r) => r.groupChat.messages.length > 0);
    if (live.length === 0) return [];
    const counts = await prisma.groupChatMessage.groupBy({
      by: ['groupChatId'],
      where: {
        deletedAt: null, authorId: { not: userId },
        OR: live.map((r) => this.unreadWhere(r.groupChat.id, userId, r.lastReadAt)),
      },
      _count: { _all: true },
    });
    const unreadOf = new Map(counts.map((c) => [c.groupChatId, c._count._all]));
    return live.map((r) => {
      const gc = r.groupChat;
      const activity = (gc.tournament ?? gc.event)!;
      const last = gc.messages[0];
      return {
        kind: 'group' as const,
        id: (gc.tournamentId ?? gc.eventId)!,
        groupKind: (gc.tournamentId ? 'tournament' : 'event') as GroupChatKind,
        club: activity.club,
        title: activity.name,
        avatar: null,
        lastMessage: {
          body: last.deletedAt ? '' : last.body,
          hasImage: !last.deletedAt && !!last.imageUrl,
          mine: last.authorId === userId,
          deleted: last.deletedAt != null,
        },
        lastMessageAt: last.createdAt.toISOString(),
        unreadCount: unreadOf.get(gc.id) ?? 0,
        state: gc.closedAt ? ('closed' as const) : ('open' as const),
        stateLabel: gc.closedAt ? 'Fermé' : null,
      };
    });
  }

  async postMessage(clubId: string, kind: GroupChatKind, objectId: string, userId: string, rawBody: string): Promise<GroupChatMessageDTO> {
    await this.assertOwnsObject(clubId, kind, objectId);
    const chat = await this.assertMember(kind, objectId, userId);
    if (chat.closedAt) throw new Error('GROUP_CHAT_CLOSED');
    await this.assertCanPost(kind, objectId, userId);
    const body = rawBody.trim().slice(0, this.MAX_BODY);
    if (!body) throw new Error('VALIDATION_ERROR');
    await assertRateLimit('group:post', userId, 12, 60);
    const row = await prisma.groupChatMessage.create({
      data: { groupChatId: chat.id, authorId: userId, body },
      select: { id: true, authorId: true, body: true, imageUrl: true, createdAt: true, editedAt: true, deletedAt: true, author: { select: { firstName: true, lastName: true, avatarUrl: true } } },
    });
    const dto = this.toMessageDTO(row);
    this.broadcastNewMessage(chat.id, dto);
    try { await notifyGroupChatMessage(kind, objectId, dto.id, userId); }
    catch (err) { console.error('[groupChat] notification échouée', err); }
    return dto;
  }

  async postImageMessage(clubId: string, kind: GroupChatKind, objectId: string, userId: string, file: { buffer: Buffer; mimetype: string }, caption: string): Promise<GroupChatMessageDTO> {
    await this.assertOwnsObject(clubId, kind, objectId);
    const chat = await this.assertMember(kind, objectId, userId);
    if (chat.closedAt) throw new Error('GROUP_CHAT_CLOSED');
    await this.assertCanPost(kind, objectId, userId);
    await assertRateLimit('group:post', userId, 12, 60);
    await assertRateLimit('group:image', userId, 20, 3600);
    const { buffer: processed, ext } = await reencodeImage(file.buffer);
    const relPath = `${chat.id}/${Date.now()}-${Math.round(Math.random() * 1e9)}.${ext}`;
    const absPath = path.join(GROUP_CHAT_DIR, relPath);
    await fs.promises.mkdir(path.dirname(absPath), { recursive: true });
    await fs.promises.writeFile(absPath, processed);
    try {
      const row = await prisma.groupChatMessage.create({
        data: { groupChatId: chat.id, authorId: userId, body: caption.trim().slice(0, this.MAX_BODY), imageUrl: relPath },
        select: { id: true, authorId: true, body: true, imageUrl: true, createdAt: true, editedAt: true, deletedAt: true, author: { select: { firstName: true, lastName: true, avatarUrl: true } } },
      });
      const dto = this.toMessageDTO(row);
      this.broadcastNewMessage(chat.id, dto);
      try { await notifyGroupChatMessage(kind, objectId, dto.id, userId); }
      catch (err) { console.error('[groupChat] notification échouée', err); }
      return dto;
    } catch (e) {
      await fs.promises.unlink(absPath).catch(() => {});
      throw e;
    }
  }

  /** Appelé par le cron à la clôture des inscriptions. Idempotent (no-op si déjà créé/désactivé/vide). */
  async createIfMissing(kind: GroupChatKind, objectId: string): Promise<void> {
    // Type guard (plutôt qu'un cast) : `obj` a un shape différent selon `kind` (l'hôte s'appelle
    // refereeUserId sur Tournament, organizerUserId sur ClubEvent), donc chaque branche
    // interroge et lit son propre modèle.
    let groupChatEnabled: boolean;
    let hostUserId: string | null = null;
    if (kind === 'tournament') {
      const obj = await prisma.tournament.findUnique({ where: { id: objectId }, select: { id: true, groupChatEnabled: true, refereeUserId: true } });
      if (!obj) return;
      groupChatEnabled = obj.groupChatEnabled;
      hostUserId = obj.refereeUserId;
    } else {
      const obj = await prisma.clubEvent.findUnique({ where: { id: objectId }, select: { id: true, groupChatEnabled: true, organizerUserId: true } });
      if (!obj) return;
      groupChatEnabled = obj.groupChatEnabled;
      hostUserId = obj.organizerUserId;
    }
    if (!groupChatEnabled) return;

    const existing = await prisma.groupChat.findUnique({ where: this.groupChatWhere(kind, objectId), select: { id: true } });
    if (existing) return;

    const now = new Date();
    const userIds: string[] = [];
    if (kind === 'tournament') {
      // occupiesSpotWhere (pas un statut CONFIRMED nu) : une inscription DUE dont le délai de
      // paiement est déjà écoulé n'occupe plus réellement de place (cf. registrationPayment.ts)
      // — elle ne doit pas devenir membre du groupe (fuite « membre fantôme » côté impayés).
      const regs = await prisma.tournamentRegistration.findMany({ where: { tournamentId: objectId, ...occupiesSpotWhere(now) }, select: { captainUserId: true, partnerUserId: true } });
      for (const r of regs) { userIds.push(r.captainUserId, r.partnerUserId); }
    } else {
      const regs = await prisma.eventRegistration.findMany({ where: { eventId: objectId, ...(occupiesSpotWhere(now) as any) }, select: { userId: true } });
      for (const r of regs) userIds.push(r.userId);
    }
    // ⚠️ Ordre load-bearing : le garde-fou « 0 inscrit → on sort » reste AVANT l'ajout de l'hôte.
    // Sinon une épreuve déserte mais dotée d'un hôte créerait un groupe d'une seule personne,
    // absurde et définitif (le `existing` en tête de méthode le traiterait comme « déjà créé »).
    if (userIds.length === 0) return;
    if (hostUserId) userIds.push(hostUserId);

    try {
      await prisma.$transaction(async (tx) => {
        const chat = await tx.groupChat.create({ data: this.groupChatWhere(kind, objectId) });
        // lastReadAt au présent (pas null) : on entre dans un fil au présent, jamais avec tout
        // son historique en non-lus (cf. syncPromotion/syncHost, même règle).
        await tx.groupChatMember.createMany({
          data: [...new Set(userIds)].map((userId) => ({ groupChatId: chat.id, userId, lastReadAt: now })),
          skipDuplicates: true,
        });
      });
    } catch (err) {
      // Course de création concurrente (cron + bascule de l'interrupteur au même instant) :
      // le @@unique tournamentId/eventId de GroupChat rejette le 2e create en P2002 → no-op,
      // quelqu'un d'autre a déjà créé le groupe. Sans la transaction ci-dessus, un crash entre
      // le create et le createMany laisserait un GroupChat à 0 membre, invisible et
      // irréparable (`existing` le traiterait comme « déjà créé » pour toujours).
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
    }
  }

  /** Un binôme/joueur promu depuis la liste d'attente rejoint le groupe s'il est encore ouvert. Best-effort côté appelant. */
  async syncPromotion(kind: GroupChatKind, objectId: string, ...userIds: string[]): Promise<void> {
    const chat = await prisma.groupChat.findUnique({ where: this.groupChatWhere(kind, objectId), select: { id: true, closedAt: true } });
    if (!chat || chat.closedAt) return;
    for (const userId of userIds) {
      // lastReadAt au présent : un binôme promu depuis la liste d'attente n'hérite pas de tout
      // l'historique du groupe en non-lus.
      await prisma.groupChatMember.upsert({
        where: { groupChatId_userId: { groupChatId: chat.id, userId } },
        create: { groupChatId: chat.id, userId, lastReadAt: new Date() },
        update: {},
      });
    }
  }

  /** Un joueur retiré (désinscription ou retrait staff) perd l'accès s'il était membre. Best-effort côté appelant. */
  async syncRemoval(kind: GroupChatKind, objectId: string, ...userIds: string[]): Promise<void> {
    const chat = await prisma.groupChat.findUnique({ where: this.groupChatWhere(kind, objectId), select: { id: true } });
    if (!chat) return;
    await prisma.groupChatMember.deleteMany({ where: { groupChatId: chat.id, userId: { in: userIds } } });
  }

  /**
   * L'hôte (J/A ou organisateur) est désigné, remplacé ou retiré APRÈS la création du groupe.
   * Sans ceci, un hôte nommé une fois les inscriptions closes reste enfermé dehors — et côté
   * event c'est bloquant, puisqu'il est le seul membre côté club.
   * Best-effort côté appelant, no-op si le groupe n'existe pas ou est déjà fermé.
   *
   * ⚠️ L'ancien hôte n'est retiré QUE s'il n'occupe pas par ailleurs une place d'inscrit :
   * changer de J/A ne doit jamais éjecter du groupe un joueur légitimement inscrit.
   */
  async syncHost(kind: GroupChatKind, objectId: string, previousUserId: string | null, nextUserId: string | null): Promise<void> {
    if (previousUserId === nextUserId) return;
    const chat = await prisma.groupChat.findUnique({ where: this.groupChatWhere(kind, objectId), select: { id: true, closedAt: true } });
    if (!chat || chat.closedAt) return;

    if (previousUserId) {
      const stillRegistered = await this.occupiesSpot(kind, objectId, previousUserId);
      if (!stillRegistered) {
        await prisma.groupChatMember.deleteMany({ where: { groupChatId: chat.id, userId: previousUserId } });
      }
    }
    if (nextUserId) {
      // lastReadAt au présent : même règle que syncPromotion.
      await prisma.groupChatMember.upsert({
        where: { groupChatId_userId: { groupChatId: chat.id, userId: nextUserId } },
        create: { groupChatId: chat.id, userId: nextUserId, lastReadAt: new Date() },
        update: {},
      });
    }
  }

  /** Le joueur occupe-t-il une place non annulée sur cette épreuve ? (garde-fou de syncHost) */
  private async occupiesSpot(kind: GroupChatKind, objectId: string, userId: string): Promise<boolean> {
    if (kind === 'tournament') {
      const r = await prisma.tournamentRegistration.findFirst({
        where: { tournamentId: objectId, status: { not: 'CANCELLED' }, OR: [{ captainUserId: userId }, { partnerUserId: userId }] },
        select: { id: true },
      });
      return !!r;
    }
    const r = await prisma.eventRegistration.findFirst({
      where: { eventId: objectId, userId, status: { not: 'CANCELLED' } },
      select: { id: true },
    });
    return !!r;
  }

  /** Le tournoi/event est annulé : ferme le groupe s'il existe et est encore ouvert. Best-effort côté appelant. */
  async syncCancellation(kind: GroupChatKind, objectId: string): Promise<void> {
    const chat = await prisma.groupChat.findUnique({ where: this.groupChatWhere(kind, objectId), select: { id: true, closedAt: true } });
    if (chat && !chat.closedAt) {
      await prisma.groupChat.update({ where: { id: chat.id }, data: { closedAt: new Date(), closedById: null } });
    }
  }

  /** Chemin absolu + mime d'une photo du groupe, pour diffusion en streaming authentifié. */
  async imagePathFor(kind: GroupChatKind, objectId: string, userId: string, messageId: string): Promise<{ absPath: string; mime: string }> {
    const chat = await this.assertMember(kind, objectId, userId);
    const msg = await prisma.groupChatMessage.findUnique({
      where: { id: messageId },
      select: { groupChatId: true, imageUrl: true, deletedAt: true },
    });
    if (!msg || msg.groupChatId !== chat.id || msg.deletedAt || !msg.imageUrl) throw new Error('MESSAGE_NOT_FOUND');
    if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9.-]+$/.test(msg.imageUrl)) throw new Error('MESSAGE_NOT_FOUND'); // anti-traversée
    const ext = msg.imageUrl.split('.').pop()!.toLowerCase();
    const mime = ext === 'jpg' ? 'image/jpeg' : ext === 'png' ? 'image/png' : 'image/webp';
    return { absPath: path.join(GROUP_CHAT_DIR, msg.imageUrl), mime };
  }

  /** Suppression best-effort du fichier photo (confidentialité) — jamais bloquant. */
  private unlinkImage(relPath: string): void {
    if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9.-]+$/.test(relPath)) return;
    fs.promises.unlink(path.join(GROUP_CHAT_DIR, relPath)).catch(() => {});
  }

  /** Corrige son PROPRE message. Le groupe n'offrait que « Signaler », là où le DM et le
   *  chat de partie offrent édition et suppression depuis toujours : une faute dans
   *  « RDV 9h au lieu de 10h » restait affichée à tous les inscrits, définitivement.
   *
   *  ⚠️ AUTEUR SEUL (l'hôte peut supprimer, jamais réécrire les mots de quelqu'un d'autre).
   *  ⚠️ Refusé sur un groupe FERMÉ — contrairement à la suppression, qui reste ouverte pour
   *  que la modération puisse agir sur un fil clos (miroir du chat de partie). */
  async editMessage(clubId: string, kind: GroupChatKind, objectId: string, userId: string, messageId: string, rawBody: string): Promise<GroupChatMessageDTO> {
    await this.assertOwnsObject(clubId, kind, objectId);
    const chat = await this.assertMember(kind, objectId, userId);
    if (chat.closedAt) throw new Error('GROUP_CHAT_CLOSED');
    const body = rawBody.trim().slice(0, this.MAX_BODY);
    if (!body) throw new Error('VALIDATION_ERROR');
    // Chaque enregistrement rediffuse le message en SSE à tout le groupe : bucket propre,
    // jamais 'group:post' (corriger ne consomme pas le droit d'écrire, ni l'inverse).
    await assertRateLimit('group:edit', userId, 20, 60);

    const msg = await prisma.groupChatMessage.findUnique({
      where: { id: messageId },
      select: { id: true, authorId: true, groupChatId: true, deletedAt: true },
    });
    if (!msg || msg.groupChatId !== chat.id || msg.deletedAt) throw new Error('MESSAGE_NOT_FOUND');
    if (msg.authorId !== userId) throw new Error('NOT_ALLOWED');

    const updated = await prisma.groupChatMessage.update({
      where: { id: messageId },
      data: { body, editedAt: new Date() },
      select: { id: true, authorId: true, body: true, imageUrl: true, createdAt: true, editedAt: true, deletedAt: true, author: { select: { firstName: true, lastName: true, avatarUrl: true } } },
    });
    const dto = this.toMessageDTO(updated);
    this.broadcastNewMessage(chat.id, dto);
    return dto;
  }

  /** Supprime un message : AUTEUR, HÔTE de l'épreuve (J/A ou organisateur), ou staff
   *  OWNER/ADMIN du club — même hiérarchie que le chat de partie ouverte.
   *
   *  ⚠️ Reste permis sur un groupe FERMÉ : la modération doit pouvoir retirer un message
   *  d'un fil clos, exactement comme sur une partie annulée. */
  async deleteMessage(clubId: string, kind: GroupChatKind, objectId: string, userId: string, messageId: string): Promise<GroupChatMessageDTO> {
    await this.assertOwnsObject(clubId, kind, objectId);
    const chat = await this.assertMember(kind, objectId, userId);

    const msg = await prisma.groupChatMessage.findUnique({
      where: { id: messageId },
      select: { id: true, authorId: true, groupChatId: true },
    });
    if (!msg || msg.groupChatId !== chat.id) throw new Error('MESSAGE_NOT_FOUND');

    let allowed = msg.authorId === userId || (await this.hostUserIdFor(kind, objectId)) === userId;
    if (!allowed) {
      const staff = await prisma.clubMember.findFirst({
        where: { userId, clubId, role: { in: [ClubRole.OWNER, ClubRole.ADMIN] } },
        select: { id: true },
      });
      allowed = !!staff;
    }
    if (!allowed) throw new Error('NOT_ALLOWED');

    return this.tombstone(messageId, userId);
  }

  /** Supprime (pierre tombale) un message, pour la modération club (staff OWNER/ADMIN via
   *  ModerationService.resolveClubReport — l'autorisation est déjà vérifiée par l'appelant/la
   *  route admin). Idempotent : un message déjà supprimé n'est pas re-broadcasté. */
  async deleteMessageAsModerator(messageId: string, moderatorUserId: string): Promise<GroupChatMessageDTO> {
    return this.tombstone(messageId, moderatorUserId);
  }

  /** Pose la pierre tombale, retire le fichier, diffuse. Aucune garde : les DEUX appelants
   *  (auteur/hôte/staff et modération) ont déjà vérifié le droit d'agir. */
  private async tombstone(messageId: string, byUserId: string): Promise<GroupChatMessageDTO> {
    const msg = await prisma.groupChatMessage.findUnique({
      where: { id: messageId },
      select: { id: true, authorId: true, body: true, imageUrl: true, createdAt: true, editedAt: true, deletedAt: true, groupChatId: true, author: { select: { firstName: true, lastName: true, avatarUrl: true } } },
    });
    if (!msg) throw new Error('MESSAGE_NOT_FOUND');
    if (msg.deletedAt) return this.toMessageDTO(msg); // déjà supprimé : idempotent, pas de re-broadcast

    const updated = await prisma.groupChatMessage.update({
      where: { id: messageId },
      data: { deletedAt: new Date(), deletedById: byUserId },
      select: { id: true, authorId: true, body: true, imageUrl: true, createdAt: true, editedAt: true, deletedAt: true, author: { select: { firstName: true, lastName: true, avatarUrl: true } } },
    });
    if (msg.imageUrl) this.unlinkImage(msg.imageUrl);
    const dto = this.toMessageDTO(updated);
    SSEService.getInstance().broadcastGroupChat(msg.groupChatId, { type: 'group_chat_deleted', message: dto });
    return dto;
  }

  /** Le message existe-t-il, dans CE groupe, et vivant ? (on ne réagit pas à une pierre tombale) */
  private async assertLiveMessage(groupChatId: string, messageId: string): Promise<void> {
    const msg = await prisma.groupChatMessage.findUnique({
      where: { id: messageId },
      select: { groupChatId: true, deletedAt: true },
    });
    if (!msg || msg.groupChatId !== groupChatId || msg.deletedAt) throw new Error('MESSAGE_NOT_FOUND');
  }

  private async broadcastReactions(groupChatId: string, messageId: string): Promise<ReactionDTO[]> {
    const rows = await prisma.messageReaction.findMany({
      where: { groupChatMessageId: messageId },
      orderBy: { createdAt: 'asc' },
      select: { emoji: true, userId: true },
    });
    const reactions = groupReactions(rows);
    SSEService.getInstance().broadcastGroupChat(groupChatId, { type: 'group_chat_reaction', messageId, reactions });
    return reactions;
  }

  /**
   * Pose une réaction (idempotent) et renvoie l'état COMPLET des réactions du message.
   *
   * ⚠️ Réagir est une ÉCRITURE : un groupe FERMÉ la refuse (`GROUP_CHAT_CLOSED`), exactement
   * comme il refuse un message. Un fil à moitié vivant ne s'explique pas.
   */
  async addReaction(clubId: string, kind: GroupChatKind, objectId: string, userId: string, messageId: string, emoji: string): Promise<ReactionDTO[]> {
    await this.assertOwnsObject(clubId, kind, objectId);
    const chat = await this.assertMember(kind, objectId, userId);
    if (chat.closedAt) throw new Error('GROUP_CHAT_CLOSED');
    const e = normalizeEmoji(emoji);
    await this.assertLiveMessage(chat.id, messageId);
    await assertRateLimit('group:react', userId, 60, 60);
    try { await prisma.messageReaction.create({ data: { groupChatMessageId: messageId, userId, emoji: e } }); }
    catch (err) { if ((err as { code?: string })?.code !== 'P2002') throw err; }
    return this.broadcastReactions(chat.id, messageId);
  }

  /** Retire une réaction (idempotent) et renvoie l'état complet. */
  async removeReaction(clubId: string, kind: GroupChatKind, objectId: string, userId: string, messageId: string, emoji: string): Promise<ReactionDTO[]> {
    await this.assertOwnsObject(clubId, kind, objectId);
    const chat = await this.assertMember(kind, objectId, userId);
    if (chat.closedAt) throw new Error('GROUP_CHAT_CLOSED');
    await this.assertLiveMessage(chat.id, messageId);
    await prisma.messageReaction.deleteMany({
      where: { groupChatMessageId: messageId, userId, emoji: (emoji ?? '').trim() },
    });
    return this.broadcastReactions(chat.id, messageId);
  }
}

export const groupChatService = new GroupChatService();
