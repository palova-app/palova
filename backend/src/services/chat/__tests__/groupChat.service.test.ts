import { Prisma } from '@prisma/client';
import { prisma } from '../../../db/prisma';
import { groupChatService } from '../groupChat.service';
import { assertRateLimit } from '../../infra/rateLimit';
import { reencodeImage } from '../../../utils/imagePipeline';
import { SSEService } from '../../infra/sse.service';
import { notifyGroupChatMessage } from '../../../email/notifications';

jest.mock('../../../db/prisma', () => ({
  prisma: {
    tournament: { findFirst: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
    clubEvent: { findFirst: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
    tournamentRegistration: { findMany: jest.fn(), findFirst: jest.fn() },
    eventRegistration: { findMany: jest.fn(), findFirst: jest.fn() },
    groupChat: { findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
    groupChatMember: { findUnique: jest.fn(), findMany: jest.fn(), createMany: jest.fn(), upsert: jest.fn(), update: jest.fn(), deleteMany: jest.fn() },
    groupChatMessage: { findMany: jest.fn(), create: jest.fn(), findUnique: jest.fn(), update: jest.fn(), count: jest.fn(), groupBy: jest.fn() },
    clubMember: { findFirst: jest.fn() },
    notification: { updateMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock('../../infra/rateLimit', () => ({ assertRateLimit: jest.fn() }));
jest.mock('../../../utils/imagePipeline', () => ({ reencodeImage: jest.fn() }));
jest.mock('../../infra/sse.service', () => ({ SSEService: { getInstance: jest.fn() } }));
jest.mock('fs', () => ({ promises: { mkdir: jest.fn(), writeFile: jest.fn(), unlink: jest.fn() } }));
jest.mock('../../../email/notifications', () => ({ notifyGroupChatMessage: jest.fn() }));

describe('groupChat.service — lecture', () => {
  // Même piège que « — interrupteur »/« — création & synchronisation » : mock local non reset
  // entre tests, donc beforeEach scopé pour garder .not.toHaveBeenCalled() fiable.
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('getGroupChat : exists=false si le groupe n’a pas encore été créé', async () => {
    (prisma.tournament.findFirst as jest.Mock).mockResolvedValue({ id: 't1', clubId: 'club-1' });
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue(null);
    const view = await groupChatService.getGroupChat('club-1', 'tournament', 't1', 'u1');
    expect(view).toEqual({ exists: false });
  });

  it('getGroupChat : TOURNAMENT_NOT_FOUND si le tournoi n’appartient pas au club', async () => {
    (prisma.tournament.findFirst as jest.Mock).mockResolvedValue(null);
    await expect(groupChatService.getGroupChat('club-1', 'tournament', 't1', 'u1')).rejects.toThrow('TOURNAMENT_NOT_FOUND');
  });

  it('getGroupChat : GROUP_CHAT_NOT_A_MEMBER si le groupe existe mais l’appelant n’est pas dedans', async () => {
    (prisma.tournament.findFirst as jest.Mock).mockResolvedValue({ id: 't1', clubId: 'club-1' });
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null, closedById: null });
    (prisma.groupChatMember.findUnique as jest.Mock).mockResolvedValue(null);
    await expect(groupChatService.getGroupChat('club-1', 'tournament', 't1', 'u1')).rejects.toThrow('GROUP_CHAT_NOT_A_MEMBER');
  });

  it('getGroupChat : membre → renvoie exists=true + messages', async () => {
    (prisma.tournament.findFirst as jest.Mock).mockResolvedValue({ id: 't1', clubId: 'club-1' });
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null, closedById: null });
    (prisma.groupChatMember.findUnique as jest.Mock).mockResolvedValue({ id: 'm1' });
    (prisma.groupChatMessage.findMany as jest.Mock).mockResolvedValue([
      { id: 'msg1', authorId: 'u1', body: 'salut', imageUrl: null, createdAt: new Date(), editedAt: null, deletedAt: null, author: { firstName: 'A', lastName: 'B', avatarUrl: null } },
    ]);
    (prisma.groupChatMember.findMany as jest.Mock).mockResolvedValue([
      { userId: 'u1', user: { firstName: 'A', lastName: 'B', avatarUrl: null } },
    ]);
    const view = await groupChatService.getGroupChat('club-1', 'tournament', 't1', 'u1');
    expect(view.exists).toBe(true);
    if (view.exists) {
      expect(view.messages).toHaveLength(1);
      expect(view.closed).toBe(false);
      expect(view.members).toEqual([{ userId: 'u1', name: 'A B', avatarUrl: null, isHost: false }]);
    }
  });

  it('getGroupChat : le J/A désigné du tournoi apparaît en dernier avec isHost=true', async () => {
    (prisma.tournament.findFirst as jest.Mock).mockResolvedValue({ id: 't1', clubId: 'club-1' });
    (prisma.tournament.findUnique as jest.Mock).mockResolvedValue({ refereeUserId: 'referee-1' });
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null, closedById: null });
    (prisma.groupChatMember.findUnique as jest.Mock).mockResolvedValue({ id: 'm1' });
    (prisma.groupChatMessage.findMany as jest.Mock).mockResolvedValue([]);
    // Le J/A arrive EN PREMIER dans les lignes brutes — le test prouve que le tri s'applique bien.
    (prisma.groupChatMember.findMany as jest.Mock).mockResolvedValue([
      { userId: 'referee-1', user: { firstName: 'Denis', lastName: 'Fabre', avatarUrl: null } },
      { userId: 'u1', user: { firstName: 'Hugo', lastName: 'Lefèvre', avatarUrl: null } },
    ]);
    const view = await groupChatService.getGroupChat('club-1', 'tournament', 't1', 'u1');
    expect(view.exists).toBe(true);
    if (view.exists) {
      expect(view.members).toEqual([
        { userId: 'u1', name: 'Hugo Lefèvre', avatarUrl: null, isHost: false },
        { userId: 'referee-1', name: 'Denis Fabre', avatarUrl: null, isHost: true },
      ]);
    }
  });

  it('getGroupChat sur un event : isHost=false pour tout le monde si aucun organisateur désigné', async () => {
    (prisma.clubEvent.findFirst as jest.Mock).mockResolvedValue({ id: 'e1', clubId: 'club-1' });
    (prisma.clubEvent.findUnique as jest.Mock).mockResolvedValue({ organizerUserId: null });
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null, closedById: null });
    (prisma.groupChatMember.findUnique as jest.Mock).mockResolvedValue({ id: 'm1' });
    (prisma.groupChatMessage.findMany as jest.Mock).mockResolvedValue([]);
    (prisma.groupChatMember.findMany as jest.Mock).mockResolvedValue([
      { userId: 'u1', user: { firstName: 'Hugo', lastName: 'Lefèvre', avatarUrl: null } },
    ]);
    const view = await groupChatService.getGroupChat('club-1', 'event', 'e1', 'u1');
    expect(view.exists).toBe(true);
    if (view.exists) expect(view.members).toEqual([{ userId: 'u1', name: 'Hugo Lefèvre', avatarUrl: null, isHost: false }]);
    // L'hôte d'un event se lit sur ClubEvent, jamais sur Tournament.
    expect(prisma.tournament.findUnique).not.toHaveBeenCalled();
  });

  it('getGroupChat sur un event : l’organisateur désigné apparaît en dernier avec isHost=true', async () => {
    (prisma.clubEvent.findFirst as jest.Mock).mockResolvedValue({ id: 'e1', clubId: 'club-1' });
    (prisma.clubEvent.findUnique as jest.Mock).mockResolvedValue({ organizerUserId: 'orga-1' });
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null, closedById: null });
    (prisma.groupChatMember.findUnique as jest.Mock).mockResolvedValue({ id: 'm1' });
    (prisma.groupChatMessage.findMany as jest.Mock).mockResolvedValue([]);
    // L'organisateur arrive EN PREMIER dans les lignes brutes — le test prouve que le tri s'applique.
    (prisma.groupChatMember.findMany as jest.Mock).mockResolvedValue([
      { userId: 'orga-1', user: { firstName: 'Sarah', lastName: 'Meyer', avatarUrl: null } },
      { userId: 'u1', user: { firstName: 'Hugo', lastName: 'Lefèvre', avatarUrl: null } },
    ]);
    const view = await groupChatService.getGroupChat('club-1', 'event', 'e1', 'u1');
    expect(view.exists).toBe(true);
    if (view.exists) {
      expect(view.members).toEqual([
        { userId: 'u1', name: 'Hugo Lefèvre', avatarUrl: null, isHost: false },
        { userId: 'orga-1', name: 'Sarah Meyer', avatarUrl: null, isHost: true },
      ]);
    }
  });

  it('getGroupChat : groupe fermé — les membres restent visibles', async () => {
    (prisma.tournament.findFirst as jest.Mock).mockResolvedValue({ id: 't1', clubId: 'club-1' });
    (prisma.tournament.findUnique as jest.Mock).mockResolvedValue({ refereeUserId: null });
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: new Date(), closedById: null });
    (prisma.groupChatMember.findUnique as jest.Mock).mockResolvedValue({ id: 'm1' });
    (prisma.groupChatMessage.findMany as jest.Mock).mockResolvedValue([]);
    (prisma.groupChatMember.findMany as jest.Mock).mockResolvedValue([
      { userId: 'u1', user: { firstName: 'Hugo', lastName: 'Lefèvre', avatarUrl: null } },
    ]);
    const view = await groupChatService.getGroupChat('club-1', 'tournament', 't1', 'u1');
    expect(view.exists).toBe(true);
    if (view.exists) {
      expect(view.closed).toBe(true);
      expect(view.members).toHaveLength(1);
    }
  });

  it('getGroupChat sur un event suit le même chemin (clubEvent au lieu de tournament)', async () => {
    (prisma.clubEvent.findFirst as jest.Mock).mockResolvedValue({ id: 'e1', clubId: 'club-1' });
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue(null);
    const view = await groupChatService.getGroupChat('club-1', 'event', 'e1', 'u1');
    expect(view).toEqual({ exists: false });
    expect(prisma.clubEvent.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'e1', clubId: 'club-1' } }));
  });
});

describe('groupChat.service — paires cachées jusqu’au jour J (fil d’annonces)', () => {
  const hiddenTournament = {
    refereeUserId: 'referee-1', pairsVisibility: 'DAY_OF', drawStatus: 'NONE',
    startTime: new Date(Date.now() + 86_400_000),
  };
  beforeEach(() => {
    jest.clearAllMocks();
    (prisma.tournament.findFirst as jest.Mock).mockResolvedValue({ id: 't1', clubId: 'club-1' });
    (prisma.tournament.findUnique as jest.Mock).mockResolvedValue(hiddenTournament);
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null, closedById: null });
    (prisma.groupChatMember.findUnique as jest.Mock).mockResolvedValue({ id: 'm1' });
    (prisma.groupChatMessage.findMany as jest.Mock).mockResolvedValue([]);
    (prisma.groupChatMember.findMany as jest.Mock).mockResolvedValue([
      { userId: 'referee-1', user: { firstName: 'Denis', lastName: 'Fabre', avatarUrl: null } },
      { userId: 'u1', user: { firstName: 'Hugo', lastName: 'Lefèvre', avatarUrl: null } },
      { userId: 'u2', user: { firstName: 'Léa', lastName: 'Roux', avatarUrl: null } },
    ]);
  });

  it('un inscrit ne voit que l’hôte et lui-même, et ne peut pas écrire', async () => {
    const view = await groupChatService.getGroupChat('club-1', 'tournament', 't1', 'u1');
    if (!view.exists) throw new Error('attendu');
    expect(view.members.map((m) => m.userId).sort()).toEqual(['referee-1', 'u1']);
    expect(view.announceOnly).toBe(true);
    await expect(groupChatService.postMessage('club-1', 'tournament', 't1', 'u1', 'salut')).rejects.toThrow('GROUP_CHAT_ANNOUNCE_ONLY');
    await expect(groupChatService.postImageMessage('club-1', 'tournament', 't1', 'u1', { buffer: Buffer.from(''), mimetype: 'image/png' }, ''))
      .rejects.toThrow('GROUP_CHAT_ANNOUNCE_ONLY');
  });

  it('le J/A voit tout le monde et écrit normalement', async () => {
    const view = await groupChatService.getGroupChat('club-1', 'tournament', 't1', 'referee-1');
    if (!view.exists) throw new Error('attendu');
    expect(view.members).toHaveLength(3);
    expect(view.announceOnly).toBe(false);
  });

  // Fil d'annonces CHOISI par le J/A (2026-09-29) : on n'écrit plus, mais la liste des paires
  // étant publique, les membres restent visibles.
  it('fil d’annonces choisi, paires visibles : on voit tout le monde, seul le J/A écrit', async () => {
    (prisma.tournament.findUnique as jest.Mock).mockResolvedValue({ ...hiddenTournament, pairsVisibility: 'OPEN', groupChatAnnounceOnly: true });
    const view = await groupChatService.getGroupChat('club-1', 'tournament', 't1', 'u1');
    if (!view.exists) throw new Error('attendu');
    expect(view.members).toHaveLength(3);
    expect(view.announceOnly).toBe(true);
    await expect(groupChatService.postMessage('club-1', 'tournament', 't1', 'u1', 'salut')).rejects.toThrow('GROUP_CHAT_ANNOUNCE_ONLY');
  });

  it('au jour J (tableau lancé), le groupe redevient ouvert à tous', async () => {
    (prisma.tournament.findUnique as jest.Mock).mockResolvedValue({ ...hiddenTournament, drawStatus: 'RUNNING' });
    const view = await groupChatService.getGroupChat('club-1', 'tournament', 't1', 'u1');
    if (!view.exists) throw new Error('attendu');
    expect(view.members).toHaveLength(3);
    expect(view.announceOnly).toBe(false);
  });

});

describe('groupChat.service — écriture', () => {
  const broadcast = jest.fn();
  beforeEach(() => {
    (SSEService.getInstance as jest.Mock).mockReturnValue({ broadcastGroupChat: broadcast });
    (notifyGroupChatMessage as jest.Mock).mockReset().mockResolvedValue(undefined);
  });

  it('postMessage : GROUP_CHAT_NOT_A_MEMBER si l’auteur n’est pas dans le groupe', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null });
    (prisma.groupChatMember.findUnique as jest.Mock).mockResolvedValue(null);
    await expect(groupChatService.postMessage('club-1', 'tournament', 't1', 'u1', 'salut')).rejects.toThrow('GROUP_CHAT_NOT_A_MEMBER');
  });

  it('postMessage : GROUP_CHAT_CLOSED si le groupe est fermé', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: new Date() });
    (prisma.groupChatMember.findUnique as jest.Mock).mockResolvedValue({ id: 'm1' });
    await expect(groupChatService.postMessage('club-1', 'tournament', 't1', 'u1', 'salut')).rejects.toThrow('GROUP_CHAT_CLOSED');
  });

  it('postMessage : crée le message, appelle le rate-limit bucket group:post, diffuse en SSE', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null });
    (prisma.groupChatMember.findUnique as jest.Mock).mockResolvedValue({ id: 'm1' });
    (prisma.groupChatMessage.create as jest.Mock).mockResolvedValue({
      id: 'msg1', authorId: 'u1', body: 'salut', imageUrl: null, createdAt: new Date(), editedAt: null, deletedAt: null,
      author: { firstName: 'A', lastName: 'B', avatarUrl: null },
    });
    await groupChatService.postMessage('club-1', 'tournament', 't1', 'u1', 'salut');
    expect(assertRateLimit).toHaveBeenCalledWith('group:post', 'u1', 12, 60);
    expect(broadcast).toHaveBeenCalledWith('gc1', expect.objectContaining({ type: 'group_chat_message' }));
  });

  it('postMessage : notifie les membres absents (cloche/push/email) après la diffusion SSE', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null });
    (prisma.groupChatMember.findUnique as jest.Mock).mockResolvedValue({ id: 'm1' });
    (prisma.groupChatMessage.create as jest.Mock).mockResolvedValue({
      id: 'msg1', authorId: 'u1', body: 'salut', imageUrl: null, createdAt: new Date(), editedAt: null, deletedAt: null,
      author: { firstName: 'A', lastName: 'B', avatarUrl: null },
    });
    await groupChatService.postMessage('club-1', 'tournament', 't1', 'u1', 'salut');
    expect(notifyGroupChatMessage).toHaveBeenCalledWith('tournament', 't1', 'msg1', 'u1');
  });

  it('postMessage : une notification en échec ne fait pas échouer la publication du message (best-effort)', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null });
    (prisma.groupChatMember.findUnique as jest.Mock).mockResolvedValue({ id: 'm1' });
    (prisma.groupChatMessage.create as jest.Mock).mockResolvedValue({
      id: 'msg1', authorId: 'u1', body: 'salut', imageUrl: null, createdAt: new Date(), editedAt: null, deletedAt: null,
      author: { firstName: 'A', lastName: 'B', avatarUrl: null },
    });
    (notifyGroupChatMessage as jest.Mock).mockRejectedValue(new Error('SMTP down'));
    const dto = await groupChatService.postMessage('club-1', 'tournament', 't1', 'u1', 'salut');
    expect(dto.id).toBe('msg1');
  });

  it('postImageMessage : ré-encode via reencodeImage, écrit sous group-chat/, crée le message avec imageUrl', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null });
    (prisma.groupChatMember.findUnique as jest.Mock).mockResolvedValue({ id: 'm1' });
    (reencodeImage as jest.Mock).mockResolvedValue({ buffer: Buffer.from('x'), ext: 'jpg', width: 10, height: 10 });
    (prisma.groupChatMessage.create as jest.Mock).mockResolvedValue({
      id: 'msg2', authorId: 'u1', body: '', imageUrl: 'gc1/xyz.jpg', createdAt: new Date(), editedAt: null, deletedAt: null,
      author: { firstName: 'A', lastName: 'B', avatarUrl: null },
    });
    await groupChatService.postImageMessage('club-1', 'tournament', 't1', 'u1', { buffer: Buffer.from('raw'), mimetype: 'image/jpeg' }, '');
    expect(assertRateLimit).toHaveBeenCalledWith('group:image', 'u1', 20, 3600);
    expect(reencodeImage).toHaveBeenCalled();
    expect(notifyGroupChatMessage).toHaveBeenCalledWith('tournament', 't1', 'msg2', 'u1');
  });

  it('postImageMessage : une notification en échec ne fait pas échouer la publication (best-effort)', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null });
    (prisma.groupChatMember.findUnique as jest.Mock).mockResolvedValue({ id: 'm1' });
    (reencodeImage as jest.Mock).mockResolvedValue({ buffer: Buffer.from('x'), ext: 'jpg', width: 10, height: 10 });
    (prisma.groupChatMessage.create as jest.Mock).mockResolvedValue({
      id: 'msg3', authorId: 'u1', body: '', imageUrl: 'gc1/xyz.jpg', createdAt: new Date(), editedAt: null, deletedAt: null,
      author: { firstName: 'A', lastName: 'B', avatarUrl: null },
    });
    (notifyGroupChatMessage as jest.Mock).mockRejectedValue(new Error('SMTP down'));
    const dto = await groupChatService.postImageMessage('club-1', 'tournament', 't1', 'u1', { buffer: Buffer.from('raw'), mimetype: 'image/jpeg' }, '');
    expect(dto.id).toBe('msg3');
  });
});

describe('groupChat.service — deleteMessageAsModerator', () => {
  const broadcast = jest.fn();
  beforeEach(() => {
    jest.clearAllMocks();
    (SSEService.getInstance as jest.Mock).mockReturnValue({ broadcastGroupChat: broadcast });
  });

  it('tombstone le message (deletedAt/deletedById) et diffuse group_chat_deleted en SSE', async () => {
    (prisma.groupChatMessage.findUnique as jest.Mock).mockResolvedValue({
      id: 'gm1', authorId: 'author-1', body: 'contenu', imageUrl: null, createdAt: new Date(), editedAt: null, deletedAt: null,
      groupChatId: 'gc1', author: { firstName: 'A', lastName: 'B', avatarUrl: null },
    });
    (prisma.groupChatMessage.update as jest.Mock).mockResolvedValue({
      id: 'gm1', authorId: 'author-1', body: 'contenu', imageUrl: null, createdAt: new Date(), editedAt: null, deletedAt: new Date(),
      author: { firstName: 'A', lastName: 'B', avatarUrl: null },
    });
    const dto = await groupChatService.deleteMessageAsModerator('gm1', 'mod-1');
    expect(prisma.groupChatMessage.update).toHaveBeenCalledWith({
      where: { id: 'gm1' },
      data: { deletedAt: expect.any(Date), deletedById: 'mod-1' },
      select: expect.any(Object),
    });
    expect(dto.deleted).toBe(true);
    expect(broadcast).toHaveBeenCalledWith('gc1', expect.objectContaining({ type: 'group_chat_deleted' }));
  });

  it('message introuvable → MESSAGE_NOT_FOUND', async () => {
    (prisma.groupChatMessage.findUnique as jest.Mock).mockResolvedValue(null);
    await expect(groupChatService.deleteMessageAsModerator('gm1', 'mod-1')).rejects.toThrow('MESSAGE_NOT_FOUND');
  });

  it('déjà supprimé → idempotent, pas de re-écriture ni de re-diffusion', async () => {
    (prisma.groupChatMessage.findUnique as jest.Mock).mockResolvedValue({
      id: 'gm1', authorId: 'author-1', body: '', imageUrl: null, createdAt: new Date(), editedAt: null, deletedAt: new Date(),
      groupChatId: 'gc1', author: { firstName: 'A', lastName: 'B', avatarUrl: null },
    });
    const dto = await groupChatService.deleteMessageAsModerator('gm1', 'mod-1');
    expect(dto.deleted).toBe(true);
    expect(prisma.groupChatMessage.update).not.toHaveBeenCalled();
    expect(broadcast).not.toHaveBeenCalled();
  });
});

describe('groupChat.service — interrupteur', () => {
  // Ce fichier mocke `prisma` via un factory local (pas le mock global __mocks__/prisma.ts,
  // qui n'est pas reset entre tests). Les assertions .not.toHaveBeenCalled() ci-dessous ont
  // besoin d'un historique d'appels propre à chaque test.
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('toggleEnabled(false) avant clôture : pose juste le flag, pas de GroupChat à fermer', async () => {
    (prisma.tournament.findFirst as jest.Mock).mockResolvedValue({ id: 't1', clubId: 'club-1' });
    (prisma.tournament.update as jest.Mock).mockResolvedValue({});
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue(null);
    await groupChatService.toggleEnabled('club-1', 'tournament', 't1', 'staff-1', false);
    expect(prisma.tournament.update).toHaveBeenCalledWith({ where: { id: 't1' }, data: { groupChatEnabled: false } });
  });

  it('toggleEnabled(false) après création : ferme le groupe existant (closedAt, closedById)', async () => {
    (prisma.tournament.findFirst as jest.Mock).mockResolvedValue({ id: 't1', clubId: 'club-1' });
    (prisma.tournament.update as jest.Mock).mockResolvedValue({});
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null });
    (prisma.groupChat.update as jest.Mock).mockResolvedValue({});
    await groupChatService.toggleEnabled('club-1', 'tournament', 't1', 'staff-1', false);
    expect(prisma.groupChat.update).toHaveBeenCalledWith({ where: { id: 'gc1' }, data: { closedAt: expect.any(Date), closedById: 'staff-1' } });
  });

  it('toggleEnabled(false) sur un groupe déjà fermé : idempotent, pas de double-écriture', async () => {
    (prisma.tournament.findFirst as jest.Mock).mockResolvedValue({ id: 't1', clubId: 'club-1' });
    (prisma.tournament.update as jest.Mock).mockResolvedValue({});
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: new Date('2026-01-01') });
    await groupChatService.toggleEnabled('club-1', 'tournament', 't1', 'staff-1', false);
    expect(prisma.groupChat.update).not.toHaveBeenCalled();
  });

  it('toggleEnabled(true) : pose juste le flag, ne rouvre jamais un groupe fermé', async () => {
    (prisma.tournament.findFirst as jest.Mock).mockResolvedValue({ id: 't1', clubId: 'club-1' });
    (prisma.tournament.update as jest.Mock).mockResolvedValue({});
    await groupChatService.toggleEnabled('club-1', 'tournament', 't1', 'staff-1', true);
    expect(prisma.groupChat.update).not.toHaveBeenCalled();
    expect(prisma.tournament.update).toHaveBeenCalledWith({ where: { id: 't1' }, data: { groupChatEnabled: true } });
  });
});

describe('groupChat.service — création & synchronisation', () => {
  // Même piège que « — interrupteur » ci-dessus : mock local non reset entre tests, donc
  // beforeEach scopé pour garder les .not.toHaveBeenCalled() fiables.
  beforeEach(() => {
    jest.clearAllMocks();
    // createIfMissing enveloppe désormais create+createMany dans une transaction (Gap 2) :
    // par défaut le callback s'exécute contre le même mock `prisma` (tx === prisma ici),
    // donc les assertions existantes sur prisma.groupChat.create / groupChatMember.createMany
    // restent valables sans changement.
    (prisma.$transaction as jest.Mock).mockImplementation((cb: any) => cb(prisma));
  });

  it('createIfMissing : no-op si groupChatEnabled=false', async () => {
    (prisma.tournament.findUnique as jest.Mock).mockResolvedValue({ id: 't1', groupChatEnabled: false, refereeUserId: null });
    await groupChatService.createIfMissing('tournament', 't1');
    expect(prisma.groupChat.create).not.toHaveBeenCalled();
  });

  it('createIfMissing : no-op si un GroupChat existe déjà', async () => {
    (prisma.tournament.findUnique as jest.Mock).mockResolvedValue({ id: 't1', groupChatEnabled: true, refereeUserId: null });
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc-existing' });
    await groupChatService.createIfMissing('tournament', 't1');
    expect(prisma.groupChat.create).not.toHaveBeenCalled();
  });

  it('createIfMissing : no-op si 0 inscrit confirmé', async () => {
    (prisma.tournament.findUnique as jest.Mock).mockResolvedValue({ id: 't1', groupChatEnabled: true, refereeUserId: null });
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.tournamentRegistration.findMany as jest.Mock).mockResolvedValue([]);
    await groupChatService.createIfMissing('tournament', 't1');
    expect(prisma.groupChat.create).not.toHaveBeenCalled();
  });

  it('createIfMissing : 0 inscrit + un J/A désigné → toujours aucun groupe', async () => {
    // Le J/A était poussé DANS la branche tournoi, donc AVANT le garde-fou : un tournoi désert
    // avec un J/A créait un groupe d'une seule personne, définitif. L'hôte remonte après le garde-fou.
    (prisma.tournament.findUnique as jest.Mock).mockResolvedValue({ id: 't1', groupChatEnabled: true, refereeUserId: 'ref-1' });
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.tournamentRegistration.findMany as jest.Mock).mockResolvedValue([]);
    await groupChatService.createIfMissing('tournament', 't1');
    expect(prisma.groupChat.create).not.toHaveBeenCalled();
  });

  it('createIfMissing (tournoi) : crée le groupe + 1 membre par joueur des binômes confirmés + le J/A', async () => {
    (prisma.tournament.findUnique as jest.Mock).mockResolvedValue({ id: 't1', groupChatEnabled: true, refereeUserId: 'ref-1' });
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.tournamentRegistration.findMany as jest.Mock).mockResolvedValue([
      { captainUserId: 'c1', partnerUserId: 'p1' },
      { captainUserId: 'c2', partnerUserId: 'p2' },
    ]);
    (prisma.groupChat.create as jest.Mock).mockResolvedValue({ id: 'gc-new' });
    await groupChatService.createIfMissing('tournament', 't1');
    // Gap 1 : occupiesSpotWhere (PAID/NONE ou DUE non expirée), plus un statut CONFIRMED nu —
    // sinon une DUE dont le délai de paiement est écoulé deviendrait à tort membre du groupe.
    expect(prisma.tournamentRegistration.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        tournamentId: 't1',
        status: 'CONFIRMED',
        OR: [
          { paymentStatus: { in: ['PAID', 'NONE'] } },
          { paymentStatus: 'DUE', paymentDeadline: { gt: expect.any(Date) } },
        ],
      },
    }));
    // lastReadAt au présent (pas null) : on entre dans un fil au présent, sans hériter de
    // l'historique en non-lus.
    expect(prisma.groupChatMember.createMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        { groupChatId: 'gc-new', userId: 'c1', lastReadAt: expect.any(Date) },
        { groupChatId: 'gc-new', userId: 'p1', lastReadAt: expect.any(Date) },
        { groupChatId: 'gc-new', userId: 'c2', lastReadAt: expect.any(Date) },
        { groupChatId: 'gc-new', userId: 'p2', lastReadAt: expect.any(Date) },
        { groupChatId: 'gc-new', userId: 'ref-1', lastReadAt: expect.any(Date) },
      ]),
      skipDuplicates: true,
    });
  });

  it('createIfMissing (tournoi) : crée le groupe + les membres à l’intérieur d’une même transaction', async () => {
    (prisma.tournament.findUnique as jest.Mock).mockResolvedValue({ id: 't1', groupChatEnabled: true, refereeUserId: null });
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.tournamentRegistration.findMany as jest.Mock).mockResolvedValue([{ captainUserId: 'c1', partnerUserId: 'p1' }]);
    (prisma.groupChat.create as jest.Mock).mockResolvedValue({ id: 'gc-new' });
    await groupChatService.createIfMissing('tournament', 't1');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('createIfMissing : un P2002 sur groupChat.create (course de création concurrente) est avalé, pas propagé', async () => {
    (prisma.tournament.findUnique as jest.Mock).mockResolvedValue({ id: 't1', groupChatEnabled: true, refereeUserId: null });
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.tournamentRegistration.findMany as jest.Mock).mockResolvedValue([{ captainUserId: 'c1', partnerUserId: 'p1' }]);
    (prisma.$transaction as jest.Mock).mockImplementation(() => {
      throw new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x', meta: { target: ['tournamentId'] } });
    });
    await expect(groupChatService.createIfMissing('tournament', 't1')).resolves.toBeUndefined();
  });

  it('createIfMissing : une erreur autre que P2002 pendant la transaction n’est PAS avalée', async () => {
    (prisma.tournament.findUnique as jest.Mock).mockResolvedValue({ id: 't1', groupChatEnabled: true, refereeUserId: null });
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.tournamentRegistration.findMany as jest.Mock).mockResolvedValue([{ captainUserId: 'c1', partnerUserId: 'p1' }]);
    (prisma.$transaction as jest.Mock).mockImplementation(() => { throw new Error('DB_DOWN'); });
    await expect(groupChatService.createIfMissing('tournament', 't1')).rejects.toThrow('DB_DOWN');
  });

  it('createIfMissing (event) : 1 membre par inscrit confirmé, aucun hôte si pas d’organisateur', async () => {
    (prisma.clubEvent.findUnique as jest.Mock).mockResolvedValue({ id: 'e1', groupChatEnabled: true, organizerUserId: null });
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.eventRegistration.findMany as jest.Mock).mockResolvedValue([{ userId: 'u1' }, { userId: 'u2' }]);
    (prisma.groupChat.create as jest.Mock).mockResolvedValue({ id: 'gc-new2' });
    await groupChatService.createIfMissing('event', 'e1');
    expect(prisma.eventRegistration.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        eventId: 'e1',
        status: 'CONFIRMED',
        OR: [
          { paymentStatus: { in: ['PAID', 'NONE'] } },
          { paymentStatus: 'DUE', paymentDeadline: { gt: expect.any(Date) } },
        ],
      },
    }));
    expect(prisma.groupChatMember.createMany).toHaveBeenCalledWith({
      data: [
        { groupChatId: 'gc-new2', userId: 'u1', lastReadAt: expect.any(Date) },
        { groupChatId: 'gc-new2', userId: 'u2', lastReadAt: expect.any(Date) },
      ],
      skipDuplicates: true,
    });
  });

  it('syncPromotion : ajoute le joueur promu si le groupe existe et est ouvert', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null });
    await groupChatService.syncPromotion('tournament', 't1', 'newly-promoted');
    expect(prisma.groupChatMember.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { groupChatId_userId: { groupChatId: 'gc1', userId: 'newly-promoted' } },
    }));
  });

  it('syncPromotion : no-op si le groupe est fermé ou inexistant', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue(null);
    await groupChatService.syncPromotion('tournament', 't1', 'u1');
    expect(prisma.groupChatMember.upsert).not.toHaveBeenCalled();
  });

  it('syncRemoval : retire le joueur du groupe s’il y était', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1' });
    await groupChatService.syncRemoval('tournament', 't1', 'u1');
    expect(prisma.groupChatMember.deleteMany).toHaveBeenCalledWith({ where: { groupChatId: 'gc1', userId: { in: ['u1'] } } });
  });

  it('syncCancellation : ferme le groupe ouvert quand le tournoi/event est annulé', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null });
    await groupChatService.syncCancellation('tournament', 't1');
    expect(prisma.groupChat.update).toHaveBeenCalledWith({ where: { id: 'gc1' }, data: { closedAt: expect.any(Date), closedById: null } });
  });
});

describe('GroupChatService.createIfMissing — event', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (prisma.$transaction as jest.Mock).mockImplementation((cb: any) => cb(prisma));
  });

  it('ajoute l’organisateur aux inscrits', async () => {
    (prisma.clubEvent.findUnique as jest.Mock).mockResolvedValue({ id: 'e1', groupChatEnabled: true, organizerUserId: 'orga' });
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.eventRegistration.findMany as jest.Mock).mockResolvedValue([{ userId: 'j1' }, { userId: 'j2' }]);
    (prisma.groupChat.create as jest.Mock).mockResolvedValue({ id: 'gc1' });
    (prisma.groupChatMember.createMany as jest.Mock).mockResolvedValue({ count: 3 });

    await groupChatService.createIfMissing('event', 'e1');

    const data = ((prisma.groupChatMember.createMany as jest.Mock).mock.calls[0][0] as any).data;
    expect(data.map((d: any) => d.userId).sort()).toEqual(['j1', 'j2', 'orga']);
  });

  it('sans organisateur désigné, ne crée que les inscrits', async () => {
    (prisma.clubEvent.findUnique as jest.Mock).mockResolvedValue({ id: 'e1', groupChatEnabled: true, organizerUserId: null });
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.eventRegistration.findMany as jest.Mock).mockResolvedValue([{ userId: 'j1' }]);
    (prisma.groupChat.create as jest.Mock).mockResolvedValue({ id: 'gc1' });
    (prisma.groupChatMember.createMany as jest.Mock).mockResolvedValue({ count: 1 });

    await groupChatService.createIfMissing('event', 'e1');

    const data = ((prisma.groupChatMember.createMany as jest.Mock).mock.calls[0][0] as any).data;
    expect(data.map((d: any) => d.userId)).toEqual(['j1']);
  });

  it('aucun inscrit : ne crée AUCUN groupe, même avec un organisateur désigné', async () => {
    // Le garde-fou « 0 inscrit → on sort » doit rester AVANT l'ajout de l'hôte : sinon un event
    // désert créerait un groupe d'une seule personne, que `existing` rendrait ensuite définitif.
    (prisma.clubEvent.findUnique as jest.Mock).mockResolvedValue({ id: 'e1', groupChatEnabled: true, organizerUserId: 'orga' });
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.eventRegistration.findMany as jest.Mock).mockResolvedValue([]);

    await groupChatService.createIfMissing('event', 'e1');

    expect(prisma.groupChat.create).not.toHaveBeenCalled();
  });
});

describe('GroupChatService.syncHost', () => {
  // Même piège que les describes voisins : mock local non reset entre tests, donc beforeEach
  // scopé pour garder les .not.toHaveBeenCalled() fiables.
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('ajoute le nouvel hôte au groupe ouvert', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null });
    (prisma.groupChatMember.upsert as jest.Mock).mockResolvedValue({});
    await groupChatService.syncHost('event', 'e1', null, 'orga2');
    expect(prisma.groupChatMember.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { groupChatId_userId: { groupChatId: 'gc1', userId: 'orga2' } } }),
    );
  });

  it('retire l’ancien hôte qui n’est pas inscrit', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null });
    (prisma.eventRegistration.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.groupChatMember.deleteMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.groupChatMember.upsert as jest.Mock).mockResolvedValue({});
    await groupChatService.syncHost('event', 'e1', 'orga1', 'orga2');
    expect(prisma.groupChatMember.deleteMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { groupChatId: 'gc1', userId: 'orga1' } }),
    );
  });

  it('NE retire PAS un ancien hôte qui occupe par ailleurs une place d’inscrit', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null });
    (prisma.eventRegistration.findFirst as jest.Mock).mockResolvedValue({ id: 'r1' });
    (prisma.groupChatMember.upsert as jest.Mock).mockResolvedValue({});
    await groupChatService.syncHost('event', 'e1', 'orga1', 'orga2');
    expect(prisma.groupChatMember.deleteMany).not.toHaveBeenCalled();
  });

  // Même garde-fou, côté tournoi : le J/A sortant est très souvent aussi un joueur inscrit
  // (capitaine OU partenaire). Changer de J/A ne doit jamais l'éjecter de son propre groupe.
  it('NE retire PAS un ancien J/A qui est capitaine ou partenaire d’une inscription non annulée', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null });
    (prisma.tournamentRegistration.findFirst as jest.Mock).mockResolvedValue({ id: 'r1' });
    (prisma.groupChatMember.upsert as jest.Mock).mockResolvedValue({});
    await groupChatService.syncHost('tournament', 't1', 'ref1', 'ref2');
    expect(prisma.tournamentRegistration.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        tournamentId: 't1',
        status: { not: 'CANCELLED' },
        OR: [{ captainUserId: 'ref1' }, { partnerUserId: 'ref1' }],
      }),
    }));
    expect(prisma.groupChatMember.deleteMany).not.toHaveBeenCalled();
    // le nouveau J/A entre quand même
    expect(prisma.groupChatMember.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { groupChatId_userId: { groupChatId: 'gc1', userId: 'ref2' } } }),
    );
  });

  it('no-op si le groupe est fermé', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: new Date() });
    await groupChatService.syncHost('event', 'e1', 'orga1', 'orga2');
    expect(prisma.groupChatMember.upsert).not.toHaveBeenCalled();
    expect(prisma.groupChatMember.deleteMany).not.toHaveBeenCalled();
  });

  // Un PATCH admin qui renvoie le même hôte (ré-enregistrement du formulaire sans changer le
  // champ) ne doit RIEN faire — pas même lire le groupe.
  it('previousUserId === nextUserId : no-op complet, aucune requête', async () => {
    await groupChatService.syncHost('event', 'e1', 'orga1', 'orga1');
    expect(prisma.groupChat.findUnique).not.toHaveBeenCalled();
    expect(prisma.groupChatMember.upsert).not.toHaveBeenCalled();
    expect(prisma.groupChatMember.deleteMany).not.toHaveBeenCalled();
    expect(prisma.eventRegistration.findFirst).not.toHaveBeenCalled();
  });
});

describe('groupChat.service — imagePathFor', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('message trouvé avec image → absPath sous GROUP_CHAT_DIR + mime déduit de l’extension', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null });
    (prisma.groupChatMember.findUnique as jest.Mock).mockResolvedValue({ id: 'm1' });
    (prisma.groupChatMessage.findUnique as jest.Mock).mockResolvedValue({ groupChatId: 'gc1', imageUrl: 'gc1/photo.png', deletedAt: null });
    const r = await groupChatService.imagePathFor('tournament', 't1', 'u1', 'msg1');
    expect(r.mime).toBe('image/png');
    expect(r.absPath.replace(/\\/g, '/')).toMatch(/gc1\/photo\.png$/);
  });

  it('message introuvable → MESSAGE_NOT_FOUND', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null });
    (prisma.groupChatMember.findUnique as jest.Mock).mockResolvedValue({ id: 'm1' });
    (prisma.groupChatMessage.findUnique as jest.Mock).mockResolvedValue(null);
    await expect(groupChatService.imagePathFor('tournament', 't1', 'u1', 'msg1')).rejects.toThrow('MESSAGE_NOT_FOUND');
  });

  it('imageUrl de forme suspecte (anti-traversée) → MESSAGE_NOT_FOUND', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null });
    (prisma.groupChatMember.findUnique as jest.Mock).mockResolvedValue({ id: 'm1' });
    (prisma.groupChatMessage.findUnique as jest.Mock).mockResolvedValue({ groupChatId: 'gc1', imageUrl: '../../etc/passwd', deletedAt: null });
    await expect(groupChatService.imagePathFor('tournament', 't1', 'u1', 'msg1')).rejects.toThrow('MESSAGE_NOT_FOUND');
  });

  it('non-membre → GROUP_CHAT_NOT_A_MEMBER (assertMember lève avant toute lecture du message)', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null });
    (prisma.groupChatMember.findUnique as jest.Mock).mockResolvedValue(null);
    await expect(groupChatService.imagePathFor('tournament', 't1', 'u1', 'msg1')).rejects.toThrow('GROUP_CHAT_NOT_A_MEMBER');
    expect(prisma.groupChatMessage.findUnique).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SOURDINE — un inscrit est mis d'office dans le groupe à la clôture. Sans ce
// réglage, sa seule échappatoire au bruit était de couper la catégorie GROUP_CHAT
// pour TOUS ses groupes, dans ses préférences de notification.
// ⚠️ Sourdine et non « quitter » : un inscrit doit rester joignable par le J/A.
// ─────────────────────────────────────────────────────────────────────────────

describe('sourdine', () => {
  function primeMember(mutedAt: Date | null) {
    (prisma.tournament.findFirst as jest.Mock).mockResolvedValue({ id: 't1', clubId: 'club-1' });
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null, closedById: null });
    (prisma.groupChatMember.findUnique as jest.Mock).mockResolvedValue({ id: 'm1', mutedAt });
    (prisma.groupChatMessage.findMany as jest.Mock).mockResolvedValue([]);
    (prisma.groupChatMember.findMany as jest.Mock).mockResolvedValue([]);
  }

  it('la vue porte l’état de sourdine DU LECTEUR', async () => {
    primeMember(new Date('2026-08-17T09:00:00Z'));
    const view = await groupChatService.getGroupChat('club-1', 'tournament', 't1', 'u1');
    expect(view.exists && view.muted).toBe(true);

    primeMember(null);
    const view2 = await groupChatService.getGroupChat('club-1', 'tournament', 't1', 'u1');
    expect(view2.exists && view2.muted).toBe(false);
  });

  it('setMuted(true) horodate, setMuted(false) efface', async () => {
    primeMember(null);
    (prisma.groupChatMember.update as jest.Mock).mockResolvedValue({});

    await groupChatService.setMuted('club-1', 'tournament', 't1', 'u1', true);
    expect(prisma.groupChatMember.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { mutedAt: expect.any(Date) },
    }));

    await groupChatService.setMuted('club-1', 'tournament', 't1', 'u1', false);
    expect(prisma.groupChatMember.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: { mutedAt: null },
    }));
  });

  it('un non-membre ne peut pas se mettre en sourdine → GROUP_CHAT_NOT_A_MEMBER', async () => {
    (prisma.tournament.findFirst as jest.Mock).mockResolvedValue({ id: 't1', clubId: 'club-1' });
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null });
    (prisma.groupChatMember.findUnique as jest.Mock).mockResolvedValue(null);

    await expect(groupChatService.setMuted('club-1', 'tournament', 't1', 'inconnu', true))
      .rejects.toThrow('GROUP_CHAT_NOT_A_MEMBER');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// ÉDITION / SUPPRESSION par l'auteur — le groupe n'offrait QUE « Signaler », là où
// le DM et le chat de partie offrent les deux depuis toujours. Une faute de frappe
// dans « RDV 9h au lieu de 10h » restait affichée à tous les inscrits, définitivement.
// ─────────────────────────────────────────────────────────────────────────────

describe('édition et suppression dans un groupe', () => {
  function primeOpenGroup() {
    (prisma.tournament.findFirst as jest.Mock).mockResolvedValue({ id: 't1', clubId: 'club-1' });
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null });
    (prisma.groupChatMember.findUnique as jest.Mock).mockResolvedValue({ id: 'm1', mutedAt: null });
    (SSEService.getInstance as jest.Mock).mockReturnValue({ broadcastGroupChat: jest.fn() });
  }

  function msgBy(authorId: string, over: { deletedAt?: Date | null; imageUrl?: string | null } = {}) {
    (prisma.groupChatMessage.findUnique as jest.Mock).mockResolvedValue({
      id: 'msg1', authorId, body: 'RDV 9h', imageUrl: over.imageUrl ?? null,
      createdAt: new Date(), editedAt: null, deletedAt: over.deletedAt ?? null, groupChatId: 'gc1',
      author: { firstName: 'A', lastName: 'B', avatarUrl: null },
    });
    (prisma.groupChatMessage.update as jest.Mock).mockResolvedValue({
      id: 'msg1', authorId, body: over.deletedAt !== undefined ? 'RDV 9h' : 'RDV 10h', imageUrl: null,
      createdAt: new Date(), editedAt: new Date(), deletedAt: over.deletedAt ?? null,
      author: { firstName: 'A', lastName: 'B', avatarUrl: null },
    });
  }

  it('l’auteur corrige son message → edited, rediffusé', async () => {
    primeOpenGroup();
    msgBy('u1');

    const dto = await groupChatService.editMessage('club-1', 'tournament', 't1', 'u1', 'msg1', '  RDV 10h  ');

    expect(prisma.groupChatMessage.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'msg1' }, data: { body: 'RDV 10h', editedAt: expect.any(Date) },
    }));
    expect(dto.body).toBe('RDV 10h');
  });

  it('un tiers ne modifie pas le message d’un autre → NOT_ALLOWED', async () => {
    primeOpenGroup();
    msgBy('quelquun-dautre');

    await expect(groupChatService.editMessage('club-1', 'tournament', 't1', 'u1', 'msg1', 'pirate'))
      .rejects.toThrow('NOT_ALLOWED');
  });

  it('groupe FERMÉ : plus de correction possible → GROUP_CHAT_CLOSED', async () => {
    primeOpenGroup();
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: new Date() });

    await expect(groupChatService.editMessage('club-1', 'tournament', 't1', 'u1', 'msg1', 'trop tard'))
      .rejects.toThrow('GROUP_CHAT_CLOSED');
  });

  it('body vide → VALIDATION_ERROR', async () => {
    primeOpenGroup();
    msgBy('u1');

    await expect(groupChatService.editMessage('club-1', 'tournament', 't1', 'u1', 'msg1', '   '))
      .rejects.toThrow('VALIDATION_ERROR');
  });

  it('l’auteur supprime son message (pierre tombale)', async () => {
    primeOpenGroup();
    msgBy('u1', { deletedAt: null });
    (prisma.groupChatMessage.update as jest.Mock).mockResolvedValue({
      id: 'msg1', authorId: 'u1', body: 'RDV 9h', imageUrl: null,
      createdAt: new Date(), editedAt: null, deletedAt: new Date(),
      author: { firstName: 'A', lastName: 'B', avatarUrl: null },
    });

    const dto = await groupChatService.deleteMessage('club-1', 'tournament', 't1', 'u1', 'msg1');

    expect(dto.deleted).toBe(true);
    expect(dto.body).toBe('');
  });

  it('l’HÔTE (J/A) supprime le message d’un autre', async () => {
    primeOpenGroup();
    (prisma.tournament.findUnique as jest.Mock).mockResolvedValue({ refereeUserId: 'ja1' });
    msgBy('quelquun-dautre');
    (prisma.groupChatMessage.update as jest.Mock).mockResolvedValue({
      id: 'msg1', authorId: 'quelquun-dautre', body: 'x', imageUrl: null,
      createdAt: new Date(), editedAt: null, deletedAt: new Date(),
      author: { firstName: 'A', lastName: 'B', avatarUrl: null },
    });

    const dto = await groupChatService.deleteMessage('club-1', 'tournament', 't1', 'ja1', 'msg1');
    expect(dto.deleted).toBe(true);
  });

  it('un tiers sans droit ne supprime pas → NOT_ALLOWED', async () => {
    primeOpenGroup();
    (prisma.tournament.findUnique as jest.Mock).mockResolvedValue({ refereeUserId: 'ja1' });
    msgBy('quelquun-dautre');
    (prisma.clubMember.findFirst as jest.Mock).mockResolvedValue(null);

    await expect(groupChatService.deleteMessage('club-1', 'tournament', 't1', 'u1', 'msg1'))
      .rejects.toThrow('NOT_ALLOWED');
  });

  // Miroir du chat de partie : la modération doit rester possible sur un fil clos.
  it('groupe FERMÉ : la SUPPRESSION reste possible (contrairement à l’édition)', async () => {
    primeOpenGroup();
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: new Date() });
    msgBy('u1');
    (prisma.groupChatMessage.update as jest.Mock).mockResolvedValue({
      id: 'msg1', authorId: 'u1', body: 'x', imageUrl: null,
      createdAt: new Date(), editedAt: null, deletedAt: new Date(),
      author: { firstName: 'A', lastName: 'B', avatarUrl: null },
    });

    const dto = await groupChatService.deleteMessage('club-1', 'tournament', 't1', 'u1', 'msg1');
    expect(dto.deleted).toBe(true);
  });
});

describe('groupChat.service — curseur de lecture', () => {
  beforeEach(() => jest.clearAllMocks());

  it('markRead avance le curseur ET éteint la cloche du fil', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null });
    (prisma.groupChatMember.findUnique as jest.Mock).mockResolvedValue({ id: 'm1' });
    await groupChatService.markRead('tournament', 't1', 'u1');
    expect(prisma.groupChatMember.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { groupChatId_userId: { groupChatId: 'gc1', userId: 'u1' } },
    }));
    expect(prisma.notification.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        userId: 'u1', type: 'group_chat.message', readAt: null,
        data: { path: ['tournamentId'], equals: 't1' },
      }),
    }));
  });

  it('markRead d’un event vise eventId, pas tournamentId', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc2', closedAt: null });
    (prisma.groupChatMember.findUnique as jest.Mock).mockResolvedValue({ id: 'm2' });
    await groupChatService.markRead('event', 'e1', 'u1');
    expect(prisma.notification.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ data: { path: ['eventId'], equals: 'e1' } }),
    }));
  });

  it('markRead sur un fil inexistant ou sans adhésion échoue (assertMember)', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue(null);
    await expect(groupChatService.markRead('tournament', 't1', 'u1')).rejects.toThrow('GROUP_CHAT_NOT_FOUND');
  });

  it('countUnread : 1 seule requête de comptage, quel que soit le nombre de groupes', async () => {
    (prisma.groupChatMember.findMany as jest.Mock).mockResolvedValue([
      { groupChatId: 'gc1', lastReadAt: new Date('2026-09-01T10:00:00Z') },
      { groupChatId: 'gc2', lastReadAt: null },
      { groupChatId: 'gc3', lastReadAt: new Date('2026-09-02T10:00:00Z') },
    ]);
    (prisma.groupChatMessage.count as jest.Mock).mockResolvedValue(7);
    await expect(groupChatService.countUnread('u1')).resolves.toBe(7);
    expect(prisma.groupChatMessage.count).toHaveBeenCalledTimes(1);
    const arg = (prisma.groupChatMessage.count as jest.Mock).mock.calls[0][0];
    expect(arg.where.deletedAt).toBeNull();
    expect(arg.where.authorId).toEqual({ not: 'u1' });
    expect(arg.where.OR).toHaveLength(3);
    // Un groupe sans curseur compte TOUT son historique.
    expect(arg.where.OR[1]).toEqual({ groupChatId: 'gc2' });
  });

  it('countUnread rend 0 sans aucune requête de comptage si le lecteur n’a aucun groupe', async () => {
    (prisma.groupChatMember.findMany as jest.Mock).mockResolvedValue([]);
    await expect(groupChatService.countUnread('u1')).resolves.toBe(0);
    expect(prisma.groupChatMessage.count).not.toHaveBeenCalled();
  });

  it('un groupe EN SOURDINE compte quand même', async () => {
    // mutedAt coupe la sonnerie (email + push), jamais le fil : le lecteur reste destinataire
    // de la cloche, donc le compteur doit rester juste.
    (prisma.groupChatMember.findMany as jest.Mock).mockResolvedValue([
      { groupChatId: 'gc1', lastReadAt: null, mutedAt: new Date() },
    ]);
    (prisma.groupChatMessage.count as jest.Mock).mockResolvedValue(4);
    await expect(groupChatService.countUnread('u1')).resolves.toBe(4);
    const arg = (prisma.groupChatMessage.count as jest.Mock).mock.calls[0][0];
    expect(JSON.stringify(arg)).not.toContain('mutedAt');
  });

  it('syncPromotion pose un curseur au présent (pas de non-lus hérités)', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null });
    await groupChatService.syncPromotion('tournament', 't1', 'u9');
    const arg = (prisma.groupChatMember.upsert as jest.Mock).mock.calls[0][0];
    expect(arg.create.lastReadAt).toBeInstanceOf(Date);
  });

  it('syncHost pose un curseur au présent pour le nouvel hôte', async () => {
    (prisma.groupChat.findUnique as jest.Mock).mockResolvedValue({ id: 'gc1', closedAt: null });
    await groupChatService.syncHost('tournament', 't1', null, 'ja-2');
    const arg = (prisma.groupChatMember.upsert as jest.Mock).mock.calls[0][0];
    expect(arg.create.lastReadAt).toBeInstanceOf(Date);
  });
});

describe('groupChat.service — source de la boîte de réception', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (prisma.groupChatMessage.groupBy as jest.Mock).mockResolvedValue([]);
  });

  const member = (over: Record<string, unknown> = {}) => ({
    lastReadAt: null,
    groupChat: {
      id: 'gc1', closedAt: null, tournamentId: 't1', eventId: null,
      tournament: { name: 'Open P250', club: { slug: 'demo', name: 'Padel Arena', accentColor: '#d6ff3f' } },
      event: null, messages: [], ...over,
    },
  });

  it('un fil SANS message n’entre pas dans la boîte', async () => {
    (prisma.groupChatMember.findMany as jest.Mock).mockResolvedValue([member()]);
    await expect(groupChatService.listInboxThreads('u1')).resolves.toEqual([]);
    expect(prisma.groupChatMessage.groupBy).not.toHaveBeenCalled();
  });

  it('un fil FERMÉ reste listé, marqué et daté du dernier message', async () => {
    (prisma.groupChatMember.findMany as jest.Mock).mockResolvedValue([member({
      closedAt: new Date('2026-09-04T08:00:00Z'),
      messages: [{ body: 'RDV 8h30', imageUrl: null, authorId: 'u2', deletedAt: null, createdAt: new Date('2026-09-03T10:00:00Z') }],
    })]);
    const rows = await groupChatService.listInboxThreads('u1');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual(expect.objectContaining({
      kind: 'group', id: 't1', groupKind: 'tournament', title: 'Open P250',
      state: 'closed', stateLabel: 'Fermé', lastMessageAt: '2026-09-03T10:00:00.000Z',
    }));
  });

  it('un fil OUVERT porte le compteur de non-lus calculé par groupBy', async () => {
    (prisma.groupChatMember.findMany as jest.Mock).mockResolvedValue([member({
      messages: [{ body: 'coucou', imageUrl: null, authorId: 'u2', deletedAt: null, createdAt: new Date('2026-09-05T10:00:00Z') }],
    })]);
    (prisma.groupChatMessage.groupBy as jest.Mock).mockResolvedValue([{ groupChatId: 'gc1', _count: { _all: 3 } }]);
    const rows = await groupChatService.listInboxThreads('u1');
    expect(rows[0].unreadCount).toBe(3);
    expect(rows[0].state).toBe('open');
    expect(rows[0].stateLabel).toBeNull();
  });
});
