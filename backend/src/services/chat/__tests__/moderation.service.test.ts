import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import '../../../__mocks__/redis';

const mockDispatch = jest.fn();
jest.mock('../../notification/dispatcher', () => ({ dispatch: (...a: unknown[]) => mockDispatch(...a) }));

import { ModerationService } from '../moderation.service';

const CLUB = { id: 'club-1', name: 'Padel Arena', slug: 'padel-arena', logoUrl: null, accentColor: '#000', timezone: 'Europe/Paris', address: null, city: null, contactPhone: null, contactEmail: null };

describe('ModerationService — reportOpenMatchMessage', () => {
  let service: ModerationService;
  beforeEach(() => {
    service = new ModerationService();
    mockDispatch.mockReset().mockResolvedValue(undefined);
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-1', status: 'ACTIVE' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
    prismaMock.reservation.findUnique.mockResolvedValue({
      visibility: 'PUBLIC', status: 'CONFIRMED', startTime: new Date(),
      resource: { clubId: 'club-1', name: 'Court 1', club: { timezone: 'Europe/Paris' } },
      participants: [{ userId: 'org', isOrganizer: true }],
    } as any);
    prismaMock.openMatchMessage.findUnique.mockResolvedValue({
      id: 'm1', reservationId: 'resa-1', userId: 'author-1', deletedAt: null,
    } as any);
  });

  it('crée le signalement et notifie le staff par email + notification in-app (dispatch)', async () => {
    prismaMock.messageReport.create.mockResolvedValue({ id: 'rep-1' } as any);
    prismaMock.openMatchMessage.findUnique
      .mockResolvedValueOnce({ id: 'm1', reservationId: 'resa-1', userId: 'author-1', deletedAt: null } as any)
      .mockResolvedValueOnce({
        body: 'propos', user: { firstName: 'A', lastName: 'B' },
        reservation: { startTime: new Date('2026-07-14T18:00:00Z'), resource: { name: 'Court 1' } },
      } as any);
    prismaMock.club.findUnique.mockResolvedValueOnce({ id: 'club-1', status: 'ACTIVE' } as any).mockResolvedValueOnce(CLUB as any);
    prismaMock.clubMember.findMany.mockResolvedValue([{ user: { id: 'owner-1', email: 'owner@x.fr' } }] as any);

    const r = await service.reportOpenMatchMessage('club-demo', 'resa-1', 'm1', 'reporter-1', { reason: 'SPAM', detail: 'gênant' });
    expect(r.id).toBe('rep-1');
    expect(prismaMock.messageReport.create).toHaveBeenCalledWith({
      data: { openMatchMessageId: 'm1', reporterId: 'reporter-1', clubId: 'club-1', reason: 'SPAM', detail: 'gênant' },
    });
    await new Promise((r2) => setImmediate(r2)); // laisse le .catch best-effort se résoudre
    expect(mockDispatch).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'owner-1', clubId: 'club-1', category: 'MODERATION', type: 'moderation.report',
      email: expect.objectContaining({ to: 'owner@x.fr' }),
    }));
  });

  it('auto-signalement refusé → VALIDATION_ERROR', async () => {
    await expect(
      service.reportOpenMatchMessage('club-demo', 'resa-1', 'm1', 'author-1', { reason: 'SPAM', detail: null }),
    ).rejects.toThrow('VALIDATION_ERROR');
  });

  it('message d une autre résa ou supprimé → MESSAGE_NOT_FOUND', async () => {
    prismaMock.openMatchMessage.findUnique.mockResolvedValue({ id: 'm1', reservationId: 'resa-X', userId: 'author-1', deletedAt: null } as any);
    await expect(
      service.reportOpenMatchMessage('club-demo', 'resa-1', 'm1', 'reporter-1', { reason: 'SPAM', detail: null }),
    ).rejects.toThrow('MESSAGE_NOT_FOUND');
  });

  it('motif invalide → VALIDATION_ERROR', async () => {
    await expect(
      service.reportOpenMatchMessage('club-demo', 'resa-1', 'm1', 'reporter-1', { reason: 'NAWAK', detail: null }),
    ).rejects.toThrow('VALIDATION_ERROR');
  });

  it('détail > 500 caractères → VALIDATION_ERROR', async () => {
    await expect(
      service.reportOpenMatchMessage('club-demo', 'resa-1', 'm1', 'reporter-1', { reason: 'SPAM', detail: 'x'.repeat(501) }),
    ).rejects.toThrow('VALIDATION_ERROR');
  });

  it('non-membre du club → refusé par la garde d accès (RESERVATION_NOT_FOUND)', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue({
      visibility: 'PUBLIC', status: 'CONFIRMED', resource: { clubId: 'club-AUTRE' }, participants: [],
    } as any);
    await expect(
      service.reportOpenMatchMessage('club-demo', 'resa-1', 'm1', 'reporter-1', { reason: 'SPAM', detail: null }),
    ).rejects.toThrow('RESERVATION_NOT_FOUND');
  });

  it('doublon (P2002) → idempotent, renvoie le signalement existant', async () => {
    prismaMock.messageReport.create.mockRejectedValue({ code: 'P2002' });
    prismaMock.messageReport.findUniqueOrThrow.mockResolvedValue({ id: 'rep-existant' } as any);
    const r = await service.reportOpenMatchMessage('club-demo', 'resa-1', 'm1', 'reporter-1', { reason: 'SPAM', detail: null });
    expect(r.id).toBe('rep-existant');
  });
});

describe('ModerationService — resolveClubReport', () => {
  let service: ModerationService;
  beforeEach(() => {
    service = new ModerationService();
  });

  it('DELETE : tombstone le message via OpenMatchChatService, clôt tous les OPEN du même message', async () => {
    prismaMock.messageReport.findUnique.mockResolvedValue({ id: 'rep-1', clubId: 'club-1', openMatchMessageId: 'm1', status: 'OPEN' } as any);
    prismaMock.messageReport.updateMany.mockResolvedValue({ count: 2 } as any);
    prismaMock.club.findUnique
      .mockResolvedValueOnce({ slug: 'padel-arena' } as any) // resolveClubReport : lookup du slug par id
      .mockResolvedValueOnce({ id: 'club-1', status: 'ACTIVE' } as any); // OpenMatchChatService.deleteMessage : lookup par slug
    prismaMock.clubMember.findFirst.mockResolvedValue({ id: 'cm1' } as any); // mod-1 est staff OWNER/ADMIN
    prismaMock.reservation.findUnique.mockResolvedValue({
      resource: { clubId: 'club-1' }, participants: [{ userId: 'org', isOrganizer: true }],
    } as any);
    prismaMock.openMatchMessage.findUnique
      .mockResolvedValueOnce({ reservationId: 'resa-1', deletedAt: null } as any) // 1er appel : lookup du message rapporté
      .mockResolvedValueOnce({
        id: 'm1', reservationId: 'resa-1', userId: 'author-1', deletedAt: null,
        user: { id: 'author-1', firstName: 'A', lastName: 'B', avatarUrl: null },
      } as any); // 2e appel : dans OpenMatchChatService.deleteMessage
    prismaMock.openMatchMessage.update.mockResolvedValue({
      id: 'm1', body: 'x', createdAt: new Date(), deletedAt: new Date(),
      user: { id: 'author-1', firstName: 'A', lastName: 'B', avatarUrl: null },
    } as any);
    prismaMock.messageReport.findUniqueOrThrow.mockResolvedValue({
      id: 'rep-1', reason: 'SPAM', detail: null, status: 'RESOLVED', resolution: 'DELETED',
      createdAt: new Date(), resolvedAt: new Date(),
      reporter: { id: 'r1', firstName: 'R', lastName: 'P' },
      openMatchMessage: {
        id: 'm1', body: 'x', createdAt: new Date(), deletedAt: new Date(), reservationId: 'resa-1',
        user: { id: 'author-1', firstName: 'A', lastName: 'B' },
        reservation: { startTime: new Date(), resource: { name: 'Court 1' } },
      },
    } as any);

    const row = await service.resolveClubReport('club-1', 'rep-1', 'mod-1', 'DELETE');
    expect(row.status).toBe('RESOLVED');
    expect(prismaMock.messageReport.updateMany).toHaveBeenCalledWith({
      where: { openMatchMessageId: 'm1', status: 'OPEN' },
      data: { status: 'RESOLVED', resolution: 'DELETED', resolvedById: 'mod-1', resolvedAt: expect.any(Date) },
    });
    // vue staff : le corps du message reste visible même après suppression (audit du signalement)
    expect(row.message.body).toBe('x');
    expect(row.message.deleted).toBe(true);
    // régression : un signalement de chat de partie ne doit jamais toucher le chemin groupe de chat
    expect(prismaMock.groupChatMessage.update).not.toHaveBeenCalled();
  });

  it('DELETE (groupe de chat) : tombstone le message via GroupChatService, clôt tous les OPEN du même message', async () => {
    prismaMock.messageReport.findUnique.mockResolvedValue({
      id: 'rep-3', clubId: 'club-1', openMatchMessageId: null, groupChatMessageId: 'gm1', status: 'OPEN',
    } as any);
    prismaMock.messageReport.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.groupChatMessage.findUnique.mockResolvedValue({
      id: 'gm1', authorId: 'author-1', body: 'x', imageUrl: null, createdAt: new Date(), editedAt: null, deletedAt: null,
      groupChatId: 'gc1', author: { firstName: 'A', lastName: 'B', avatarUrl: null },
    } as any);
    prismaMock.groupChatMessage.update.mockResolvedValue({
      id: 'gm1', authorId: 'author-1', body: 'x', imageUrl: null, createdAt: new Date(), editedAt: null, deletedAt: new Date(),
      author: { firstName: 'A', lastName: 'B', avatarUrl: null },
    } as any);
    prismaMock.messageReport.findUniqueOrThrow.mockResolvedValue({
      id: 'rep-3', reason: 'SPAM', detail: null, status: 'RESOLVED', resolution: 'DELETED',
      createdAt: new Date(), resolvedAt: new Date(),
      reporter: { id: 'r1', firstName: 'R', lastName: 'P' },
      openMatchMessage: null,
      groupChatMessage: {
        id: 'gm1', body: 'x', createdAt: new Date(), deletedAt: new Date(),
        author: { id: 'author-1', firstName: 'A', lastName: 'B' },
        groupChat: { tournament: { id: 't1', name: 'Open de Printemps', clubId: 'club-1' }, event: null },
      },
    } as any);

    const row = await service.resolveClubReport('club-1', 'rep-3', 'mod-1', 'DELETE');
    expect(row.status).toBe('RESOLVED');
    expect(prismaMock.messageReport.updateMany).toHaveBeenCalledWith({
      where: { groupChatMessageId: 'gm1', status: 'OPEN' },
      data: { status: 'RESOLVED', resolution: 'DELETED', resolvedById: 'mod-1', resolvedAt: expect.any(Date) },
    });
    expect(prismaMock.groupChatMessage.update).toHaveBeenCalledWith({
      where: { id: 'gm1' },
      data: { deletedAt: expect.any(Date), deletedById: 'mod-1' },
      select: expect.any(Object),
    });
    expect(row.groupChat).toEqual({ kind: 'tournament', objectId: 't1', objectName: 'Open de Printemps' });
    expect(row.message.deleted).toBe(true);
    // régression : un signalement de groupe de chat ne doit jamais toucher le chemin chat de partie
    expect(prismaMock.openMatchMessage.update).not.toHaveBeenCalled();
  });

  it('REJECT (groupe de chat) : ne touche pas au message', async () => {
    prismaMock.messageReport.findUnique.mockResolvedValue({
      id: 'rep-3', clubId: 'club-1', openMatchMessageId: null, groupChatMessageId: 'gm1', status: 'OPEN',
    } as any);
    prismaMock.messageReport.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.messageReport.findUniqueOrThrow.mockResolvedValue({
      id: 'rep-3', reason: 'SPAM', detail: null, status: 'RESOLVED', resolution: 'REJECTED',
      createdAt: new Date(), resolvedAt: new Date(),
      reporter: { id: 'r1', firstName: 'R', lastName: 'P' },
      openMatchMessage: null,
      groupChatMessage: {
        id: 'gm1', body: 'x', createdAt: new Date(), deletedAt: null,
        author: { id: 'author-1', firstName: 'A', lastName: 'B' },
        groupChat: { tournament: { id: 't1', name: 'Open de Printemps', clubId: 'club-1' }, event: null },
      },
    } as any);

    const row = await service.resolveClubReport('club-1', 'rep-3', 'mod-1', 'REJECT');
    expect(row.resolution).toBe('REJECTED');
    expect(prismaMock.groupChatMessage.update).not.toHaveBeenCalled();
  });

  it('report sans aucune des deux FK club-scopées (ni openMatch ni groupe de chat) → REPORT_NOT_FOUND', async () => {
    prismaMock.messageReport.findUnique.mockResolvedValue({
      id: 'rep-4', clubId: 'club-1', openMatchMessageId: null, groupChatMessageId: null, status: 'OPEN',
    } as any);
    await expect(service.resolveClubReport('club-1', 'rep-4', 'mod-1', 'REJECT')).rejects.toThrow('REPORT_NOT_FOUND');
  });

  it('REJECT : ne touche pas au message', async () => {
    prismaMock.messageReport.findUnique.mockResolvedValue({ id: 'rep-1', clubId: 'club-1', openMatchMessageId: 'm1', status: 'OPEN' } as any);
    prismaMock.messageReport.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.messageReport.findUniqueOrThrow.mockResolvedValue({
      id: 'rep-1', reason: 'SPAM', detail: null, status: 'RESOLVED', resolution: 'REJECTED',
      createdAt: new Date(), resolvedAt: new Date(),
      reporter: { id: 'r1', firstName: 'R', lastName: 'P' },
      openMatchMessage: {
        id: 'm1', body: 'x', createdAt: new Date(), deletedAt: null, reservationId: 'resa-1',
        user: { id: 'author-1', firstName: 'A', lastName: 'B' },
        reservation: { startTime: new Date(), resource: { name: 'Court 1' } },
      },
    } as any);

    const row = await service.resolveClubReport('club-1', 'rep-1', 'mod-1', 'REJECT');
    expect(row.resolution).toBe('REJECTED');
    expect(prismaMock.openMatchMessage.update).not.toHaveBeenCalled();
  });

  it('report d un AUTRE club → REPORT_NOT_FOUND', async () => {
    prismaMock.messageReport.findUnique.mockResolvedValue({ id: 'rep-1', clubId: 'club-AUTRE', openMatchMessageId: 'm1', status: 'OPEN' } as any);
    await expect(service.resolveClubReport('club-1', 'rep-1', 'mod-1', 'REJECT')).rejects.toThrow('REPORT_NOT_FOUND');
  });

  it('déjà RESOLVED → idempotent, ne relance pas updateMany', async () => {
    prismaMock.messageReport.findUnique.mockResolvedValue({ id: 'rep-1', clubId: 'club-1', openMatchMessageId: 'm1', status: 'RESOLVED' } as any);
    prismaMock.messageReport.findUniqueOrThrow.mockResolvedValue({
      id: 'rep-1', reason: 'SPAM', detail: null, status: 'RESOLVED', resolution: 'REJECTED',
      createdAt: new Date(), resolvedAt: new Date(),
      reporter: { id: 'r1', firstName: 'R', lastName: 'P' },
      openMatchMessage: {
        id: 'm1', body: 'x', createdAt: new Date(), deletedAt: null, reservationId: 'resa-1',
        user: { id: 'author-1', firstName: 'A', lastName: 'B' },
        reservation: { startTime: new Date(), resource: { name: 'Court 1' } },
      },
    } as any);
    const row = await service.resolveClubReport('club-1', 'rep-1', 'mod-1', 'DELETE');
    expect(row.status).toBe('RESOLVED');
    expect(prismaMock.messageReport.updateMany).not.toHaveBeenCalled();
  });
});

describe('ModerationService — listClubReports', () => {
  let service: ModerationService;
  beforeEach(() => { service = new ModerationService(); });

  it('interroge avec clubId + OR openMatchMessageId/groupChatMessageId (les deux familles club-scopées, jamais le DM)', async () => {
    prismaMock.messageReport.findMany.mockResolvedValue([]);
    await service.listClubReports('club-1', {});
    expect(prismaMock.messageReport.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { clubId: 'club-1', OR: [{ openMatchMessageId: { not: null } }, { groupChatMessageId: { not: null } }] },
    }));
  });

  it('mappe un report de groupe de chat (event) avec le champ groupChat, pas match', async () => {
    prismaMock.messageReport.findMany.mockResolvedValue([{
      id: 'rep-1', reason: 'SPAM', detail: null, status: 'OPEN', resolution: null,
      createdAt: new Date(), resolvedAt: null,
      reporter: { id: 'r1', firstName: 'R', lastName: 'P' },
      openMatchMessage: null,
      groupChatMessage: {
        id: 'gm1', body: 'x', createdAt: new Date(), deletedAt: null,
        author: { id: 'author-1', firstName: 'A', lastName: 'B' },
        groupChat: { tournament: null, event: { id: 'e1', name: 'Soirée Mêlée', clubId: 'club-1' } },
      },
    }] as any);
    const rows = await service.listClubReports('club-1', {});
    expect(rows).toHaveLength(1);
    expect(rows[0].match).toBeUndefined();
    expect(rows[0].groupChat).toEqual({ kind: 'event', objectId: 'e1', objectName: 'Soirée Mêlée' });
  });

  it('mappe toujours un report de chat de partie (match), sans groupChat — régression', async () => {
    prismaMock.messageReport.findMany.mockResolvedValue([{
      id: 'rep-2', reason: 'SPAM', detail: null, status: 'OPEN', resolution: null,
      createdAt: new Date(), resolvedAt: null,
      reporter: { id: 'r1', firstName: 'R', lastName: 'P' },
      openMatchMessage: {
        id: 'm1', body: 'y', createdAt: new Date(), deletedAt: null, reservationId: 'resa-1',
        user: { id: 'author-1', firstName: 'A', lastName: 'B' },
        reservation: { startTime: new Date(), resource: { name: 'Court 1' } },
      },
      groupChatMessage: null,
    }] as any);
    const rows = await service.listClubReports('club-1', {});
    expect(rows[0].groupChat).toBeUndefined();
    expect(rows[0].match).toEqual(expect.objectContaining({ reservationId: 'resa-1', resourceName: 'Court 1' }));
  });
});

describe('ModerationService — reportDirectMessage / platform', () => {
  let service: ModerationService;
  beforeEach(() => {
    service = new ModerationService();
    mockDispatch.mockReset().mockResolvedValue(undefined);
    prismaMock.conversation.findUnique.mockResolvedValue({
      id: 'c1', clubId: 'club-1', userAId: 'reporter-1', userBId: 'author-1',
      participants: [{ userId: 'reporter-1', lastReadAt: null, user: {} }, { userId: 'author-1', lastReadAt: null, user: {} }],
    } as any);
    prismaMock.directMessage.findUnique.mockResolvedValue({
      id: 'dm1', conversationId: 'c1', authorId: 'author-1', deletedAt: null,
    } as any);
  });

  it('crée le signalement DM et notifie les superadmins par email + notification in-app (dispatch, clubId null)', async () => {
    prismaMock.messageReport.create.mockResolvedValue({ id: 'rep-2' } as any);
    prismaMock.directMessage.findUnique
      .mockResolvedValueOnce({ id: 'dm1', conversationId: 'c1', authorId: 'author-1', deletedAt: null } as any)
      .mockResolvedValueOnce({ body: 'message', imageUrl: null, author: { firstName: 'A', lastName: 'B' } } as any);
    prismaMock.user.findMany.mockResolvedValue([{ id: 'super-1', email: 'super@palova.fr' }] as any);

    const r = await service.reportDirectMessage('c1', 'dm1', 'reporter-1', { reason: 'HARASSMENT', detail: null });
    expect(r.id).toBe('rep-2');
    await new Promise((r2) => setImmediate(r2));
    expect(mockDispatch).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'super-1', clubId: null, category: 'MODERATION', type: 'moderation.report_dm',
      email: expect.objectContaining({ to: 'super@palova.fr' }),
    }));
  });

  it('tiers non-participant → CONVERSATION_NOT_FOUND', async () => {
    prismaMock.conversation.findUnique.mockResolvedValue({
      id: 'c1', clubId: 'club-1', userAId: 'author-1', userBId: 'other',
      participants: [],
    } as any);
    await expect(
      service.reportDirectMessage('c1', 'dm1', 'reporter-1', { reason: 'SPAM', detail: null }),
    ).rejects.toThrow('CONVERSATION_NOT_FOUND');
  });

  it('auto-signalement refusé → VALIDATION_ERROR', async () => {
    await expect(
      service.reportDirectMessage('c1', 'dm1', 'author-1', { reason: 'SPAM', detail: null }),
    ).rejects.toThrow('VALIDATION_ERROR');
  });

  it('resolvePlatformReport DELETE : tombstone via MessagingService.deleteMessageAsModerator', async () => {
    prismaMock.messageReport.findUnique.mockResolvedValue({ id: 'rep-2', directMessageId: 'dm1', status: 'OPEN' } as any);
    prismaMock.messageReport.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.directMessage.findUnique
      .mockResolvedValueOnce({ conversationId: 'c1', deletedAt: null } as any) // lookup pour connaître la conversation
      .mockResolvedValueOnce({ // dans deleteMessageAsModerator
        id: 'dm1', body: 'msg', imageUrl: null, createdAt: new Date(), deletedAt: null,
        author: { id: 'author-1', firstName: 'A', lastName: 'B', avatarUrl: null },
        reactions: [], conversationId: 'c1',
      } as any);
    prismaMock.directMessage.update.mockResolvedValue({
      id: 'dm1', body: 'msg', imageUrl: null, createdAt: new Date(), deletedAt: new Date(),
      author: { id: 'author-1', firstName: 'A', lastName: 'B', avatarUrl: null }, reactions: [],
    } as any);
    prismaMock.messageReport.findUniqueOrThrow.mockResolvedValue({
      id: 'rep-2', reason: 'SPAM', detail: null, status: 'RESOLVED', resolution: 'DELETED',
      createdAt: new Date(), resolvedAt: new Date(),
      reporter: { id: 'r1', firstName: 'R', lastName: 'P' },
      directMessage: {
        id: 'dm1', body: 'msg', imageUrl: null, createdAt: new Date(), deletedAt: new Date(), conversationId: 'c1',
        author: { id: 'author-1', firstName: 'A', lastName: 'B' },
      },
    } as any);

    const row = await service.resolvePlatformReport('rep-2', 'super-1', 'DELETE');
    expect(row.status).toBe('RESOLVED');
    expect(row.message.deleted).toBe(true);
    // vue superadmin : le corps du message reste visible même après suppression (audit du signalement)
    expect(row.message.body).toBe('msg');
  });

  it('resolvePlatformReport DELETE : si la suppression échoue, les signalements restent OPEN (geste rejouable)', async () => {
    // La suppression passe AVANT la clôture : un échec ne doit jamais laisser l'état menteur
    // « signalement résolu-supprimé, message toujours visible », que le court-circuit
    // status !== RESOLVED rendait définitif (aucun réessai possible).
    prismaMock.messageReport.findUnique.mockResolvedValue({ id: 'rep-2', directMessageId: 'dm1', status: 'OPEN', resolution: null } as any);
    prismaMock.directMessage.findUnique
      .mockResolvedValueOnce({ conversationId: 'c1', deletedAt: null } as any)
      .mockResolvedValueOnce({
        id: 'dm1', body: 'msg', imageUrl: null, createdAt: new Date(), deletedAt: null,
        author: { id: 'author-1', firstName: 'A', lastName: 'B', avatarUrl: null },
        reactions: [], conversationId: 'c1',
      } as any);
    prismaMock.directMessage.update.mockRejectedValue(new Error('DB_DOWN'));

    await expect(service.resolvePlatformReport('rep-2', 'super-1', 'DELETE')).rejects.toThrow('DB_DOWN');
    expect(prismaMock.messageReport.updateMany).not.toHaveBeenCalled();
  });

  it('resolvePlatformReport DELETE : rejoue la suppression d un signalement déjà clos DELETED dont le message est resté visible', async () => {
    // Rattrapage de l'état cassé historique (clôture écrite puis suppression échouée).
    prismaMock.messageReport.findUnique.mockResolvedValue({ id: 'rep-2', directMessageId: 'dm1', status: 'RESOLVED', resolution: 'DELETED' } as any);
    prismaMock.directMessage.findUnique
      .mockResolvedValueOnce({ conversationId: 'c1', deletedAt: null } as any)
      .mockResolvedValueOnce({
        id: 'dm1', body: 'msg', imageUrl: null, createdAt: new Date(), deletedAt: null,
        author: { id: 'author-1', firstName: 'A', lastName: 'B', avatarUrl: null },
        reactions: [], conversationId: 'c1',
      } as any);
    prismaMock.directMessage.update.mockResolvedValue({
      id: 'dm1', body: 'msg', imageUrl: null, createdAt: new Date(), deletedAt: new Date(),
      author: { id: 'author-1', firstName: 'A', lastName: 'B', avatarUrl: null }, reactions: [],
    } as any);
    prismaMock.messageReport.findUniqueOrThrow.mockResolvedValue({
      id: 'rep-2', reason: 'SPAM', detail: null, status: 'RESOLVED', resolution: 'DELETED',
      createdAt: new Date(), resolvedAt: new Date(),
      reporter: { id: 'r1', firstName: 'R', lastName: 'P' },
      directMessage: {
        id: 'dm1', body: 'msg', imageUrl: null, createdAt: new Date(), deletedAt: new Date(), conversationId: 'c1',
        author: { id: 'author-1', firstName: 'A', lastName: 'B' },
      },
    } as any);

    await service.resolvePlatformReport('rep-2', 'super-1', 'DELETE');
    expect(prismaMock.directMessage.update).toHaveBeenCalled(); // tombstone bien retenté
    expect(prismaMock.messageReport.updateMany).not.toHaveBeenCalled(); // la clôture, elle, ne bouge plus
  });

  it('resolvePlatformReport REJECT sur un signalement déjà clos : aucun effet (jamais de suppression)', async () => {
    prismaMock.messageReport.findUnique.mockResolvedValue({ id: 'rep-2', directMessageId: 'dm1', status: 'RESOLVED', resolution: 'REJECTED' } as any);
    prismaMock.messageReport.findUniqueOrThrow.mockResolvedValue({
      id: 'rep-2', reason: 'SPAM', detail: null, status: 'RESOLVED', resolution: 'REJECTED',
      createdAt: new Date(), resolvedAt: new Date(),
      reporter: { id: 'r1', firstName: 'R', lastName: 'P' },
      directMessage: {
        id: 'dm1', body: 'msg', imageUrl: null, createdAt: new Date(), deletedAt: null, conversationId: 'c1',
        author: { id: 'author-1', firstName: 'A', lastName: 'B' },
      },
    } as any);

    const row = await service.resolvePlatformReport('rep-2', 'super-1', 'REJECT');
    expect(row.status).toBe('RESOLVED');
    expect(prismaMock.messageReport.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.directMessage.update).not.toHaveBeenCalled();
  });

  it('platformReportImagePath : anti-traversée déjà couverte par imagePathForModerator', async () => {
    prismaMock.messageReport.findUnique.mockResolvedValue({ directMessageId: 'dm1' } as any);
    prismaMock.directMessage.findUnique.mockResolvedValue({ imageUrl: '../../etc/passwd', deletedAt: null } as any);
    await expect(service.platformReportImagePath('rep-2')).rejects.toThrow('MESSAGE_NOT_FOUND');
  });
});

describe('ModerationService — reportGroupChatMessage', () => {
  let service: ModerationService;
  const CHAT_MSG_TOURNAMENT = {
    id: 'gm1', authorId: 'author-1', deletedAt: null, groupChatId: 'gc-1',
    groupChat: { tournament: { name: 'Open de Printemps', clubId: 'club-1' }, event: null },
  };

  beforeEach(() => {
    service = new ModerationService();
    mockDispatch.mockReset().mockResolvedValue(undefined);
    prismaMock.groupChatMessage.findUnique.mockResolvedValue(CHAT_MSG_TOURNAMENT as any);
    prismaMock.groupChatMember.findUnique.mockResolvedValue({ id: 'mem-1' } as any);
  });

  it('crée le signalement et notifie le staff par email + notification in-app (dispatch) — cas tournoi', async () => {
    prismaMock.messageReport.create.mockResolvedValue({ id: 'rep-1' } as any);
    prismaMock.groupChatMessage.findUnique
      .mockResolvedValueOnce(CHAT_MSG_TOURNAMENT as any)
      .mockResolvedValueOnce({ body: 'propos', author: { firstName: 'A', lastName: 'B' } } as any);
    prismaMock.club.findUnique.mockResolvedValue(CLUB as any);
    prismaMock.clubMember.findMany.mockResolvedValue([{ user: { id: 'owner-1', email: 'owner@x.fr' } }] as any);

    const r = await service.reportGroupChatMessage('gm1', 'reporter-1', { reason: 'SPAM', detail: 'gênant' });
    expect(r.id).toBe('rep-1');
    expect(prismaMock.messageReport.create).toHaveBeenCalledWith({
      data: { groupChatMessageId: 'gm1', reporterId: 'reporter-1', clubId: 'club-1', reason: 'SPAM', detail: 'gênant' },
    });
    await new Promise((r2) => setImmediate(r2)); // laisse le .catch best-effort se résoudre
    expect(mockDispatch).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'owner-1', clubId: 'club-1', category: 'MODERATION', type: 'moderation.report',
      body: expect.stringContaining('Open de Printemps'),
      email: expect.objectContaining({ to: 'owner@x.fr' }),
    }));
  });

  it('activityLabel mentionne le nom de l événement quand le groupe appartient à un event (pas un tournoi)', async () => {
    prismaMock.messageReport.create.mockResolvedValue({ id: 'rep-2' } as any);
    prismaMock.groupChatMessage.findUnique
      .mockResolvedValueOnce({
        id: 'gm2', authorId: 'author-1', deletedAt: null, groupChatId: 'gc-2',
        groupChat: { tournament: null, event: { name: 'Soirée Mêlée', clubId: 'club-1' } },
      } as any)
      .mockResolvedValueOnce({ body: 'propos', author: { firstName: 'A', lastName: 'B' } } as any);
    prismaMock.club.findUnique.mockResolvedValue(CLUB as any);
    prismaMock.clubMember.findMany.mockResolvedValue([{ user: { id: 'owner-1', email: 'owner@x.fr' } }] as any);

    await service.reportGroupChatMessage('gm2', 'reporter-1', { reason: 'SPAM', detail: null });
    await new Promise((r2) => setImmediate(r2));
    expect(mockDispatch).toHaveBeenCalledWith(expect.objectContaining({
      body: expect.stringContaining('Soirée Mêlée'),
      email: expect.objectContaining({ html: expect.stringContaining('Soirée Mêlée') }),
    }));
  });

  it('auto-signalement refusé → VALIDATION_ERROR', async () => {
    await expect(
      service.reportGroupChatMessage('gm1', 'author-1', { reason: 'SPAM', detail: null }),
    ).rejects.toThrow('VALIDATION_ERROR');
  });

  it('non-membre du groupe de chat → GROUP_CHAT_NOT_A_MEMBER', async () => {
    prismaMock.groupChatMember.findUnique.mockResolvedValue(null);
    await expect(
      service.reportGroupChatMessage('gm1', 'reporter-1', { reason: 'SPAM', detail: null }),
    ).rejects.toThrow('GROUP_CHAT_NOT_A_MEMBER');
  });

  it('message introuvable → MESSAGE_NOT_FOUND', async () => {
    prismaMock.groupChatMessage.findUnique.mockResolvedValue(null);
    await expect(
      service.reportGroupChatMessage('gm1', 'reporter-1', { reason: 'SPAM', detail: null }),
    ).rejects.toThrow('MESSAGE_NOT_FOUND');
  });

  it('message supprimé (soft-delete) → MESSAGE_NOT_FOUND', async () => {
    prismaMock.groupChatMessage.findUnique.mockResolvedValue({ ...CHAT_MSG_TOURNAMENT, deletedAt: new Date() } as any);
    await expect(
      service.reportGroupChatMessage('gm1', 'reporter-1', { reason: 'SPAM', detail: null }),
    ).rejects.toThrow('MESSAGE_NOT_FOUND');
  });

  it('motif invalide → VALIDATION_ERROR', async () => {
    await expect(
      service.reportGroupChatMessage('gm1', 'reporter-1', { reason: 'NAWAK', detail: null }),
    ).rejects.toThrow('VALIDATION_ERROR');
  });

  it('doublon (P2002) → idempotent, renvoie le signalement existant', async () => {
    prismaMock.messageReport.create.mockRejectedValue({ code: 'P2002' });
    prismaMock.messageReport.findUniqueOrThrow.mockResolvedValue({ id: 'rep-existant' } as any);
    const r = await service.reportGroupChatMessage('gm1', 'reporter-1', { reason: 'SPAM', detail: null });
    expect(r.id).toBe('rep-existant');
    expect(prismaMock.messageReport.findUniqueOrThrow).toHaveBeenCalledWith({
      where: { groupChatMessageId_reporterId: { groupChatMessageId: 'gm1', reporterId: 'reporter-1' } },
    });
  });
});
