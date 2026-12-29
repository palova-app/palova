import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';

const dispatchMock = jest.fn();
jest.mock('../../services/notification/dispatcher', () => ({ dispatch: (...a: unknown[]) => dispatchMock(...a) }));

// Mock SSEService so notifications.ts can call getInstance().watchingUserIds() without a real server.
const getMatchUserIdsMock = jest.fn().mockResolvedValue(new Set<string>());
jest.mock('../../services/infra/sse.service', () => ({
  SSEService: {
    getInstance: () => ({ watchingUserIds: getMatchUserIdsMock }),
  },
}));

import { notifyOpenMatchChatMessage } from '../notifications';

beforeEach(() => {
  jest.clearAllMocks();
  getMatchUserIdsMock.mockResolvedValue(new Set<string>());
});

it('notifie les membres du chat sauf l auteur et sauf les connectes au SSE', async () => {
  // Reservation with 3 participants: author, present (connected via SSE), absent
  prismaMock.reservation.findUnique.mockResolvedValue({
    startTime: new Date('2026-07-01T10:00:00Z'),
    endTime: new Date('2026-07-01T11:30:00Z'),
    resource: {
      name: 'Court 1',
      club: { id: 'club1', name: 'Padel Arena', slug: 'demo', logoUrl: null, accentColor: '#5e93da', timezone: 'Europe/Paris' },
    },
    participants: [
      { userId: 'author' },
      { userId: 'present' },
      { userId: 'absent' },
    ],
    openMatchMessages: [
      { id: 'm1', body: 'coucou', user: { firstName: 'A', lastName: 'B' } },
    ],
  } as any);

  // Auteurs distincts de messages : 'author' (filtré ensuite) + 'curious' (non-participant ayant écrit)
  prismaMock.openMatchMessage.findMany.mockResolvedValue([{ userId: 'author' }, { userId: 'curious' }] as any);

  // 'present' is connected to the SSE feed → excluded
  getMatchUserIdsMock.mockResolvedValue(new Set(['present']));

  // user.findMany returns the two absent recipients with email addresses
  prismaMock.user.findMany.mockResolvedValue([
    { id: 'absent', email: 'absent@x.com', firstName: 'Absent' },
    { id: 'curious', email: 'curious@x.com', firstName: 'Curious' },
  ] as any);

  await notifyOpenMatchChatMessage('resa1', 'm1', 'author');

  // author excluded (is author), present excluded (connected), absent + curious notified
  const targets = (dispatchMock as jest.Mock).mock.calls.map((c: any[]) => c[0].userId).sort();
  expect(targets).toEqual(['absent', 'curious']);

  // Each dispatch call must carry an email payload with a 'to' address
  for (const call of (dispatchMock as jest.Mock).mock.calls) {
    expect(call[0].email).toBeDefined();
    expect(call[0].email.to).toBeTruthy();
  }
});

// Le lien mène à LA PARTIE, jamais à la liste : `/parties` n'affiche que les parties ouvertes
// à venir, donc un message reçu sur une partie déjà jouée y devenait introuvable (et la carte
// d'agenda cache « Discuter » une fois la partie passée).
it('pointe sur la partie elle-meme, pas sur la liste des parties', async () => {
  prismaMock.reservation.findUnique.mockResolvedValue({
    startTime: new Date('2026-07-01T10:00:00Z'),
    endTime: new Date('2026-07-01T11:30:00Z'),
    visibility: 'PUBLIC',
    resource: {
      name: 'Court 1',
      clubSport: { sport: { key: 'padel' } },
      club: { id: 'club1', name: 'Padel Arena', slug: 'demo', logoUrl: null, accentColor: '#5e93da', timezone: 'Europe/Paris' },
    },
    participants: [{ userId: 'author' }, { userId: 'absent' }],
    openMatchMessages: [{ id: 'm1', body: 'coucou', user: { firstName: 'A', lastName: 'B' } }],
  } as any);
  prismaMock.openMatchMessage.findMany.mockResolvedValue([{ userId: 'author' }] as any);
  prismaMock.user.findMany.mockResolvedValue([{ id: 'absent', email: 'absent@x.com', firstName: 'Absent' }] as any);

  await notifyOpenMatchChatMessage('resa1', 'm1', 'author');

  const { url, email } = (dispatchMock as jest.Mock).mock.calls[0][0];
  expect(url).toContain('/parties/resa1');
  expect(email.html).toContain('/parties/resa1');
});

// Le chat existe aussi sur une résa PRIVÉE (feuille ouverte depuis Mon agenda), que
// `/parties/:id` refuse en `RESERVATION_NOT_FOUND` : on renvoie alors à la réservation.
it('résa privée : renvoie à Mon agenda, jamais à un /parties/:id qui 404', async () => {
  prismaMock.reservation.findUnique.mockResolvedValue({
    startTime: new Date('2026-07-01T10:00:00Z'),
    endTime: new Date('2026-07-01T11:30:00Z'),
    visibility: 'PRIVATE',
    resource: {
      name: 'Court 1',
      clubSport: { sport: { key: 'padel' } },
      club: { id: 'club1', name: 'Padel Arena', slug: 'demo', logoUrl: null, accentColor: '#5e93da', timezone: 'Europe/Paris' },
    },
    participants: [{ userId: 'author' }, { userId: 'absent' }],
    openMatchMessages: [{ id: 'm1', body: 'coucou', user: { firstName: 'A', lastName: 'B' } }],
  } as any);
  prismaMock.openMatchMessage.findMany.mockResolvedValue([{ userId: 'author' }] as any);
  prismaMock.user.findMany.mockResolvedValue([{ id: 'absent', email: 'absent@x.com', firstName: 'Absent' }] as any);

  await notifyOpenMatchChatMessage('resa1', 'm1', 'author');

  const { url } = (dispatchMock as jest.Mock).mock.calls[0][0];
  expect(url).toContain('/me/reservations?resa=resa1');
  expect(url).not.toContain('/parties');
});

it('envoie une notif par message meme si une notif non lue existe deja (pas de coalescing)', async () => {
  // Even if there was a previous unread notification for this match, dispatch must still be called.
  prismaMock.reservation.findUnique.mockResolvedValue({
    startTime: new Date('2026-07-01T10:00:00Z'),
    endTime: new Date('2026-07-01T11:30:00Z'),
    resource: {
      name: 'Court 1',
      club: { id: 'club1', name: 'Padel Arena', slug: 'demo', logoUrl: null, accentColor: '#5e93da', timezone: 'Europe/Paris' },
    },
    participants: [
      { userId: 'author' },
      { userId: 'absent' },
    ],
    openMatchMessages: [
      { id: 'm2', body: 'second message', user: { firstName: 'A', lastName: 'B' } },
    ],
  } as any);

  prismaMock.openMatchMessage.findMany.mockResolvedValue([{ userId: 'author' }] as any);

  // user.findMany returns the absent recipient
  prismaMock.user.findMany.mockResolvedValue([
    { id: 'absent', email: 'absent@x.com', firstName: 'Absent' },
  ] as any);

  // Note: no notification.findFirst mock needed — coalescing is gone.

  await notifyOpenMatchChatMessage('resa1', 'm2', 'author');

  // absent is NOT skipped: one dispatch per message
  expect(dispatchMock).toHaveBeenCalledTimes(1);
  expect((dispatchMock as jest.Mock).mock.calls[0][0].userId).toBe('absent');
  expect((dispatchMock as jest.Mock).mock.calls[0][0].email.to).toBe('absent@x.com');
});

it('ne fait rien si la reservation est introuvable', async () => {
  prismaMock.reservation.findUnique.mockResolvedValue(null as any);

  await expect(notifyOpenMatchChatMessage('nope', 'm1', 'author')).resolves.toBeUndefined();
  expect(dispatchMock).not.toHaveBeenCalled();
});

it('ne fait rien si le message est introuvable dans la reservation', async () => {
  prismaMock.reservation.findUnique.mockResolvedValue({
    startTime: new Date('2026-07-01T10:00:00Z'),
    endTime: new Date('2026-07-01T11:30:00Z'),
    resource: { name: 'Court 1', club: { id: 'club1', name: 'Padel Arena', slug: 'demo', logoUrl: null, accentColor: '#5e93da' } },
    participants: [{ userId: 'author' }, { userId: 'absent' }],
    openMatchMessages: [], // message not found
  } as any);
  prismaMock.openMatchMessage.findMany.mockResolvedValue([] as any);

  await notifyOpenMatchChatMessage('resa1', 'missing-msg', 'author');
  expect(dispatchMock).not.toHaveBeenCalled();
});

// ─────────────────────────────────────────────────────────────────────────────
// COALESCING email + push
//
// Un email ET un push PAR MESSAGE et PAR destinataire : une partie à 4 qui échange
// 20 messages, c'est 60 emails et 60 push. Le DM coalesce depuis toujours ; ici non.
// ⚠️ L'in-app, lui, reste UN PAR MESSAGE : `unreadCount` compte les notifications,
// coalescer la cloche fausserait la pastille de l'onglet « Parties ».
// ─────────────────────────────────────────────────────────────────────────────

/** Fil standard : un auteur, un destinataire absent. */
function primeThread() {
  prismaMock.reservation.findUnique.mockResolvedValue({
    startTime: new Date('2026-07-01T10:00:00Z'),
    endTime: new Date('2026-07-01T11:30:00Z'),
    resource: {
      name: 'Court 1',
      club: { id: 'club1', name: 'Padel Arena', slug: 'demo', logoUrl: null, accentColor: '#5e93da', timezone: 'Europe/Paris' },
    },
    participants: [{ userId: 'author' }, { userId: 'absent' }],
    openMatchMessages: [{ id: 'm1', body: 'coucou', user: { firstName: 'A', lastName: 'B' } }],
  } as any);
  prismaMock.openMatchMessage.findMany.mockResolvedValue([{ userId: 'author' }] as any);
  prismaMock.user.findMany.mockResolvedValue([
    { id: 'absent', email: 'absent@x.com', firstName: 'Absent' },
  ] as any);
}

it('premier message non lu : email et push partent normalement', async () => {
  primeThread();
  prismaMock.notification.findMany.mockResolvedValue([] as any); // rien en attente

  await notifyOpenMatchChatMessage('resa1', 'm1', 'author');

  const call = (dispatchMock as jest.Mock).mock.calls[0][0];
  expect(call.userId).toBe('absent');
  expect(call.allowChannels?.email).not.toBe(false);
  expect(call.allowChannels?.push).not.toBe(false);
});

it('message suivant alors qu’un précédent est TOUJOURS non lu : cloche seule', async () => {
  primeThread();
  prismaMock.notification.findMany.mockResolvedValue([{ userId: 'absent' }] as any);

  await notifyOpenMatchChatMessage('resa1', 'm1', 'author');

  const call = (dispatchMock as jest.Mock).mock.calls[0][0];
  expect(call.allowChannels).toEqual({ email: false, push: false });
  // La cloche n'est jamais coupée : le compteur de non-lus en dépend.
  expect(call.allowChannels.inapp).toBeUndefined();
});

it('coalesce PAR DESTINATAIRE, pas pour tout le fil', async () => {
  prismaMock.reservation.findUnique.mockResolvedValue({
    startTime: new Date('2026-07-01T10:00:00Z'),
    endTime: new Date('2026-07-01T11:30:00Z'),
    resource: {
      name: 'Court 1',
      club: { id: 'club1', name: 'Padel Arena', slug: 'demo', logoUrl: null, accentColor: '#5e93da', timezone: 'Europe/Paris' },
    },
    participants: [{ userId: 'author' }, { userId: 'aJourDeSaLecture' }, { userId: 'enRetard' }],
    openMatchMessages: [{ id: 'm1', body: 'coucou', user: { firstName: 'A', lastName: 'B' } }],
  } as any);
  prismaMock.openMatchMessage.findMany.mockResolvedValue([{ userId: 'author' }] as any);
  prismaMock.user.findMany.mockResolvedValue([
    { id: 'aJourDeSaLecture', email: 'a@x.com', firstName: 'A' },
    { id: 'enRetard', email: 'b@x.com', firstName: 'B' },
  ] as any);
  // Seul « enRetard » traîne déjà une notification non lue de ce fil.
  prismaMock.notification.findMany.mockResolvedValue([{ userId: 'enRetard' }] as any);

  await notifyOpenMatchChatMessage('resa1', 'm1', 'author');

  const byUser = Object.fromEntries(
    (dispatchMock as jest.Mock).mock.calls.map((c: any[]) => [c[0].userId, c[0].allowChannels]),
  );
  expect(byUser['aJourDeSaLecture']).toBeUndefined();
  expect(byUser['enRetard']).toEqual({ email: false, push: false });
});
