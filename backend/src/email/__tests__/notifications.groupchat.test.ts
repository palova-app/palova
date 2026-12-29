import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';

const dispatchMock = jest.fn();
jest.mock('../../services/notification/dispatcher', () => ({ dispatch: (...a: unknown[]) => dispatchMock(...a) }));

// Mock SSEService so notifications.ts can call getInstance().watchingUserIds() without a real server.
const getGroupChatUserIdsMock = jest.fn().mockResolvedValue(new Set<string>());
jest.mock('../../services/infra/sse.service', () => ({
  SSEService: {
    getInstance: () => ({ watchingUserIds: getGroupChatUserIdsMock }),
  },
}));

import { notifyGroupChatMessage } from '../notifications';

const CLUB = { id: 'club1', name: 'Padel Arena', slug: 'demo', logoUrl: null, accentColor: '#5e93da', timezone: 'Europe/Paris' };

beforeEach(() => {
  jest.clearAllMocks();
  getGroupChatUserIdsMock.mockResolvedValue(new Set<string>());
});

it('notifie les membres du groupe sauf l auteur et sauf les connectes au SSE — cas tournoi', async () => {
  prismaMock.groupChat.findUnique.mockResolvedValue({
    id: 'gc1',
    members: [{ userId: 'author' }, { userId: 'present' }, { userId: 'absent' }],
    tournament: { id: 't1', name: 'Open de Printemps', club: CLUB },
    event: null,
  } as any);
  prismaMock.groupChatMessage.findFirst.mockResolvedValue({
    body: 'RDV à 9h', author: { firstName: 'A', lastName: 'B' },
  } as any);

  // 'present' est connecté au flux SSE du groupe → exclu
  getGroupChatUserIdsMock.mockResolvedValue(new Set(['present']));

  prismaMock.user.findMany.mockResolvedValue([
    { id: 'absent', email: 'absent@x.com', firstName: 'Absent' },
  ] as any);

  await notifyGroupChatMessage('tournament', 't1', 'm1', 'author');

  expect(dispatchMock).toHaveBeenCalledTimes(1);
  expect(dispatchMock).toHaveBeenCalledWith(expect.objectContaining({
    userId: 'absent', clubId: 'club1', category: 'GROUP_CHAT', type: 'group_chat.message',
    url: expect.stringContaining('/tournois/t1'),
    data: { tournamentId: 't1' },
    email: expect.objectContaining({ to: 'absent@x.com', subject: expect.stringContaining('Open de Printemps') }),
  }));
});

it('cas event : lien /events/:id et data.eventId', async () => {
  prismaMock.groupChat.findUnique.mockResolvedValue({
    id: 'gc2',
    members: [{ userId: 'author' }, { userId: 'absent' }],
    tournament: null,
    event: { id: 'e1', name: 'Soirée Mêlée', club: CLUB },
  } as any);
  prismaMock.groupChatMessage.findFirst.mockResolvedValue({
    body: 'ça va être top', author: { firstName: 'A', lastName: 'B' },
  } as any);
  prismaMock.user.findMany.mockResolvedValue([
    { id: 'absent', email: 'absent@x.com', firstName: 'Absent' },
  ] as any);

  await notifyGroupChatMessage('event', 'e1', 'm2', 'author');

  expect(dispatchMock).toHaveBeenCalledWith(expect.objectContaining({
    userId: 'absent', url: expect.stringContaining('/events/e1'), data: { eventId: 'e1' },
  }));
});

it('envoie une notif par message meme si un envoi precedent existe deja (pas de coalescing)', async () => {
  prismaMock.groupChat.findUnique.mockResolvedValue({
    id: 'gc1',
    members: [{ userId: 'author' }, { userId: 'absent' }],
    tournament: { id: 't1', name: 'Open de Printemps', club: CLUB },
    event: null,
  } as any);
  prismaMock.groupChatMessage.findFirst.mockResolvedValue({
    body: 'second message', author: { firstName: 'A', lastName: 'B' },
  } as any);
  prismaMock.user.findMany.mockResolvedValue([
    { id: 'absent', email: 'absent@x.com', firstName: 'Absent' },
  ] as any);

  await notifyGroupChatMessage('tournament', 't1', 'm2', 'author');

  expect(dispatchMock).toHaveBeenCalledTimes(1);
});

it('ne fait rien si le groupe de chat est introuvable', async () => {
  prismaMock.groupChat.findUnique.mockResolvedValue(null as any);
  await expect(notifyGroupChatMessage('tournament', 't1', 'm1', 'author')).resolves.toBeUndefined();
  expect(dispatchMock).not.toHaveBeenCalled();
});

it('ne fait rien si le message est introuvable dans ce groupe', async () => {
  prismaMock.groupChat.findUnique.mockResolvedValue({
    id: 'gc1', members: [{ userId: 'author' }, { userId: 'absent' }],
    tournament: { id: 't1', name: 'Open de Printemps', club: CLUB }, event: null,
  } as any);
  prismaMock.groupChatMessage.findFirst.mockResolvedValue(null as any);

  await notifyGroupChatMessage('tournament', 't1', 'missing-msg', 'author');
  expect(dispatchMock).not.toHaveBeenCalled();
});

it('ne fait rien si tous les destinataires sont exclus (auteur seul ou tous connectes au SSE)', async () => {
  prismaMock.groupChat.findUnique.mockResolvedValue({
    id: 'gc1', members: [{ userId: 'author' }],
    tournament: { id: 't1', name: 'Open de Printemps', club: CLUB }, event: null,
  } as any);
  prismaMock.groupChatMessage.findFirst.mockResolvedValue({
    body: 'salut', author: { firstName: 'A', lastName: 'B' },
  } as any);

  await notifyGroupChatMessage('tournament', 't1', 'm1', 'author');
  expect(dispatchMock).not.toHaveBeenCalled();
  expect(prismaMock.user.findMany).not.toHaveBeenCalled();
});

// ─────────────────────────────────────────────────────────────────────────────
// COALESCING email + push — c'est ici que le volume était le pire : un groupe de
// tournoi porte TOUS les inscrits (32 binômes = 64 personnes). 20 messages échangés
// faisaient jusqu'à 1280 emails, contre un plafond d'envoi de 100/jour.
// La cloche, elle, reste par message.
// ─────────────────────────────────────────────────────────────────────────────

it('coalesce email et push pour qui n’a pas encore lu, jamais la cloche', async () => {
  prismaMock.groupChat.findUnique.mockResolvedValue({
    id: 'gc1',
    members: [{ userId: 'auteur' }, { userId: 'aJour' }, { userId: 'enRetard' }],
    tournament: { id: 't1', name: 'Open de printemps', club: { id: 'club1', name: 'Padel Arena', slug: 'demo', logoUrl: null, accentColor: '#5e93da', timezone: 'Europe/Paris' } },
    event: null,
  } as any);
  prismaMock.groupChatMessage.findFirst.mockResolvedValue({
    body: 'RDV 9h', author: { firstName: 'A', lastName: 'B' },
  } as any);
  prismaMock.user.findMany.mockResolvedValue([
    { id: 'aJour', email: 'a@x.com', firstName: 'A' },
    { id: 'enRetard', email: 'b@x.com', firstName: 'B' },
  ] as any);
  prismaMock.notification.findMany.mockResolvedValue([{ userId: 'enRetard' }] as any);

  await notifyGroupChatMessage('tournament', 't1', 'm1', 'auteur');

  const byUser = Object.fromEntries(
    (dispatchMock as jest.Mock).mock.calls.map((c: any[]) => [c[0].userId, c[0].allowChannels]),
  );
  expect(byUser['aJour']).toBeUndefined();
  expect(byUser['enRetard']).toEqual({ email: false, push: false });
});

it('un membre en SOURDINE ne reçoit ni email ni push, mais garde la cloche', async () => {
  prismaMock.groupChat.findUnique.mockResolvedValue({
    id: 'gc1',
    members: [
      { userId: 'auteur', mutedAt: null },
      { userId: 'sonne', mutedAt: null },
      { userId: 'enSourdine', mutedAt: new Date('2026-08-17T09:00:00Z') },
    ],
    tournament: { id: 't1', name: 'Open de printemps', club: { id: 'club1', name: 'Padel Arena', slug: 'demo', logoUrl: null, accentColor: '#5e93da', timezone: 'Europe/Paris' } },
    event: null,
  } as any);
  prismaMock.groupChatMessage.findFirst.mockResolvedValue({
    body: 'RDV 9h', author: { firstName: 'A', lastName: 'B' },
  } as any);
  prismaMock.user.findMany.mockResolvedValue([
    { id: 'sonne', email: 'a@x.com', firstName: 'A' },
    { id: 'enSourdine', email: 'b@x.com', firstName: 'B' },
  ] as any);
  prismaMock.notification.findMany.mockResolvedValue([] as any); // personne n'a de non-lu

  await notifyGroupChatMessage('tournament', 't1', 'm1', 'auteur');

  const byUser = Object.fromEntries(
    (dispatchMock as jest.Mock).mock.calls.map((c: any[]) => [c[0].userId, c[0].allowChannels]),
  );
  expect(byUser['sonne']).toBeUndefined();
  expect(byUser['enSourdine']).toEqual({ email: false, push: false });
  // Toujours destinataire : la sourdine fait taire, elle n'exclut pas du groupe.
  expect(Object.keys(byUser)).toContain('enSourdine');
});
