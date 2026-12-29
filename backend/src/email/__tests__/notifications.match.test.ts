import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';

const dispatchMock = jest.fn();
jest.mock('../../services/notification/dispatcher', () => ({ dispatch: (...a: unknown[]) => dispatchMock(...a) }));

import { notifyMatchPendingConfirmation, notifyMatchReminder, notifyReservationRefunded, notifyMatchResultPrompt, notifyLevelChanged } from '../notifications';

const club = { id: 'club-1', name: 'Padel Arena', slug: 'arena', logoUrl: null, accentColor: '#d6ff3f', timezone: 'Europe/Paris' };

describe('notifyMatchPendingConfirmation → dispatch', () => {
  beforeEach(() => dispatchMock.mockReset());

  it('dispatch MY_MATCHES/match.pending_confirmation à chaque joueur non-auteur', async () => {
    prismaMock.match.findUnique.mockResolvedValue({
      id: 'match-1',
      sets: [[6, 4], [6, 3]],
      club,
      createdByUserId: 'author-uid',
      creator: { firstName: 'Paul', lastName: 'Martin' },
      players: [
        { userId: 'author-uid', user: { email: 'paul@x.fr', firstName: 'Paul' } },
        { userId: 'player2', user: { email: 'alice@x.fr', firstName: 'Alice' } },
        { userId: 'player3', user: { email: 'bob@x.fr', firstName: 'Bob' } },
        { userId: 'player4', user: { email: 'carol@x.fr', firstName: 'Carol' } },
      ],
    } as any);

    await notifyMatchPendingConfirmation('match-1');

    expect(dispatchMock).toHaveBeenCalledTimes(3);

    expect(dispatchMock).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'player2',
      category: 'MY_MATCHES',
      type: 'match.pending_confirmation',
      clubId: 'club-1',
      email: expect.objectContaining({ to: 'alice@x.fr' }),
    }));

    expect(dispatchMock).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'player3',
      category: 'MY_MATCHES',
      type: 'match.pending_confirmation',
      clubId: 'club-1',
      email: expect.objectContaining({ to: 'bob@x.fr' }),
    }));

    expect(dispatchMock).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'player4',
      category: 'MY_MATCHES',
      type: 'match.pending_confirmation',
      clubId: 'club-1',
      email: expect.objectContaining({ to: 'carol@x.fr' }),
    }));
  });
});

describe('notifyReservationRefunded → dispatch', () => {
  beforeEach(() => dispatchMock.mockReset());

  it('dispatch PAYMENTS/payment.refunded au propriétaire de la réservation', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue({
      id: 'resa-1',
      userId: 'owner-uid',
      startTime: new Date('2026-07-01T10:00:00Z'),
      endTime: new Date('2026-07-01T11:30:00Z'),
      user: { id: 'owner-uid', firstName: 'Sophie', email: 'sophie@x.fr' },
      resource: {
        name: 'Court 2',
        club: { id: 'club-1', name: 'Padel Arena', slug: 'arena', logoUrl: null, accentColor: '#d6ff3f', timezone: 'Europe/Paris' },
      },
    } as any);

    await notifyReservationRefunded('resa-1', [{ amount: '20.00', method: 'STRIPE' }]);

    expect(dispatchMock).toHaveBeenCalledTimes(1);
    expect(dispatchMock).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'owner-uid',
      category: 'PAYMENTS',
      type: 'payment.refunded',
      clubId: 'club-1',
      email: expect.objectContaining({ to: 'sophie@x.fr' }),
    }));
  });

  it("un remboursement attribué à un participant notifie CE participant, pas le titulaire de la réservation", async () => {
    prismaMock.reservation.findUnique.mockResolvedValue({
      id: 'resa-1',
      userId: 'owner-uid',
      startTime: new Date('2026-07-01T10:00:00Z'),
      endTime: new Date('2026-07-01T11:30:00Z'),
      user: { id: 'owner-uid', firstName: 'Sophie', email: 'sophie@x.fr' },
      resource: {
        name: 'Court 2',
        club: { id: 'club-1', name: 'Padel Arena', slug: 'arena', logoUrl: null, accentColor: '#d6ff3f', timezone: 'Europe/Paris' },
      },
    } as any);
    prismaMock.user.findMany.mockResolvedValue([
      { id: 'player-uid', firstName: 'Marc', email: 'marc@x.fr' },
    ] as any);

    await notifyReservationRefunded('resa-1', [{ amount: '6.25', method: 'ONLINE', recipientUserId: 'player-uid' }]);

    expect(dispatchMock).toHaveBeenCalledTimes(1);
    expect(dispatchMock).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'player-uid',
      category: 'PAYMENTS',
      type: 'payment.refunded',
      clubId: 'club-1',
      email: expect.objectContaining({ to: 'marc@x.fr' }),
    }));
  });

  it('mélange organisateur + participant : deux emails distincts, chacun avec SON montant', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue({
      id: 'resa-1',
      userId: 'owner-uid',
      startTime: new Date('2026-07-01T10:00:00Z'),
      endTime: new Date('2026-07-01T11:30:00Z'),
      user: { id: 'owner-uid', firstName: 'Sophie', email: 'sophie@x.fr' },
      resource: {
        name: 'Court 2',
        club: { id: 'club-1', name: 'Padel Arena', slug: 'arena', logoUrl: null, accentColor: '#d6ff3f', timezone: 'Europe/Paris' },
      },
    } as any);
    prismaMock.user.findMany.mockResolvedValue([
      { id: 'player-uid', firstName: 'Marc', email: 'marc@x.fr' },
    ] as any);

    await notifyReservationRefunded('resa-1', [
      { amount: '10.00', method: 'CASH', recipientUserId: null },
      { amount: '6.25', method: 'ONLINE', recipientUserId: 'player-uid' },
    ]);

    expect(dispatchMock).toHaveBeenCalledTimes(2);
    expect(dispatchMock).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'owner-uid',
      email: expect.objectContaining({ to: 'sophie@x.fr', subject: expect.stringContaining('Remboursement') }),
    }));
    expect(dispatchMock).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'player-uid',
      email: expect.objectContaining({ to: 'marc@x.fr' }),
    }));
    const ownerCall = dispatchMock.mock.calls.find((c) => c[0].userId === 'owner-uid')![0];
    expect(ownerCall.body).toContain('10,00');
    const playerCall = dispatchMock.mock.calls.find((c) => c[0].userId === 'player-uid')![0];
    expect(playerCall.body).toContain('6,25');
  });
});

describe('notifyMatchResultPrompt → dispatch', () => {
  beforeEach(() => dispatchMock.mockReset());

  it('dispatch MY_MATCHES/match.to_record aux 4 joueurs, sans email', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue({
      id: 'resa-1',
      resource: { name: 'Court 1', club: { ...club, levelSystemEnabled: true }, clubSport: { sport: { key: 'padel' } } },
      participants: [
        { userId: 'p1', user: { firstName: 'Alice' } },
        { userId: 'p2', user: { firstName: 'Bob' } },
        { userId: 'p3', user: { firstName: 'Carol' } },
        { userId: 'p4', user: { firstName: 'David' } },
      ],
      matches: [],
    } as any);

    await notifyMatchResultPrompt('resa-1');

    expect(dispatchMock).toHaveBeenCalledTimes(4);
    const call = dispatchMock.mock.calls[0][0];
    expect(call.category).toBe('MY_MATCHES');
    expect(call.type).toBe('match.to_record');
    expect(call.clubId).toBe('club-1');
    expect(call.email).toBeUndefined();
    // La vue Matchs de Mon agenda, pas l'alias historique `/me/matches` (qui n'existe que
    // pour les vieux liens et se contente d'y rediriger).
    expect(call.url).toContain('/me/reservations?vue=matchs');
  });

  it('ne dispatch rien si un Match non annulé existe', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue({
      id: 'resa-1',
      resource: { name: 'Court 1', club: { ...club, levelSystemEnabled: true }, clubSport: { sport: { key: 'padel' } } },
      participants: [
        { userId: 'p1', user: { firstName: 'Alice' } },
        { userId: 'p2', user: { firstName: 'Bob' } },
        { userId: 'p3', user: { firstName: 'Carol' } },
        { userId: 'p4', user: { firstName: 'David' } },
      ],
      matches: [{ status: 'PENDING' }],
    } as any);

    await notifyMatchResultPrompt('resa-1');
    expect(dispatchMock).not.toHaveBeenCalled();
  });

  it('ne dispatch rien pour un sport non-padel', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue({
      id: 'resa-1',
      resource: { name: 'Court 1', club: { ...club, levelSystemEnabled: true }, clubSport: { sport: { key: 'tennis' } } },
      participants: [
        { userId: 'p1', user: { firstName: 'Alice' } },
        { userId: 'p2', user: { firstName: 'Bob' } },
        { userId: 'p3', user: { firstName: 'Carol' } },
        { userId: 'p4', user: { firstName: 'David' } },
      ],
      matches: [],
    } as any);
    await notifyMatchResultPrompt('resa-1');
    expect(dispatchMock).not.toHaveBeenCalled();
  });
});

describe('notifyMatchReminder → dispatch ciblé', () => {
  beforeEach(() => dispatchMock.mockReset());

  it('ne dispatch qu aux destinataires fournis, réutilise le type match.pending_confirmation', async () => {
    prismaMock.match.findUnique.mockResolvedValue({
      id: 'match-1', sets: [[6, 4], [6, 3]], club,
      createdByUserId: 'author-uid',
      creator: { firstName: 'Paul', lastName: 'Martin' },
      players: [
        { userId: 'author-uid', user: { email: 'paul@x.fr', firstName: 'Paul' } },
        { userId: 'player2', user: { email: 'alice@x.fr', firstName: 'Alice' } },
        { userId: 'player3', user: { email: 'bob@x.fr', firstName: 'Bob' } },
        { userId: 'player4', user: { email: 'carol@x.fr', firstName: 'Carol' } },
      ],
    } as any);

    await notifyMatchReminder('match-1', ['player3']);

    expect(dispatchMock).toHaveBeenCalledTimes(1);
    expect(dispatchMock).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'player3', category: 'MY_MATCHES', type: 'match.pending_confirmation',
      email: expect.objectContaining({ to: 'bob@x.fr' }),
    }));
  });

  it('ne fait rien si la liste de destinataires est vide', async () => {
    await notifyMatchReminder('match-1', []);
    expect(dispatchMock).not.toHaveBeenCalled();
  });
});

/**
 * T6 — personne n'était prévenu quand son niveau bougeait : le joueur confirmait un score, et
 * son niveau changeait en silence, à un endroit qu'il fallait penser à aller regarder.
 * Version minimale assumée (décision d'Emil du 2026-08-16) : la CLOCHE seulement, après un match
 * confirmé. Ni email (ce serait un 19e type à faire personnaliser par les clubs), ni push, ni
 * nouveau réglage — d'où le plafond de canaux imposé ici, et pas une catégorie de plus.
 */
describe('notifyLevelChanged → dispatch', () => {
  beforeEach(() => dispatchMock.mockReset());

  const matchAvecNiveaux = (players: unknown[]) => prismaMock.match.findUnique.mockResolvedValue({
    id: 'match-1', sets: [[6, 4], [6, 3]], club, players,
  } as never);

  it('prévient chaque joueur dont le niveau a bougé, à la cloche seulement', async () => {
    matchAvecNiveaux([
      { userId: 'p1', ratingBefore: 5.8, ratingAfter: 6 },
      { userId: 'p2', ratingBefore: 4.2, ratingAfter: 4.1 },
    ]);

    await notifyLevelChanged('match-1');

    expect(dispatchMock).toHaveBeenCalledTimes(2);
    expect(dispatchMock).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'p1', category: 'MY_MATCHES', type: 'match.level_changed', clubId: 'club-1',
      body: expect.stringContaining('5,8'),
      allowChannels: { email: false, push: false },
    }));
    // Aucun email préparé : rien à envoyer, rien à personnaliser côté club.
    expect(dispatchMock.mock.calls.every((c) => !c[0].email)).toBe(true);
  });

  it('se tait pour un niveau inchangé, et pour une amicale (aucun niveau posé)', async () => {
    matchAvecNiveaux([
      { userId: 'p1', ratingBefore: 5.8, ratingAfter: 5.8 },
      { userId: 'p2', ratingBefore: null, ratingAfter: null },
    ]);

    await notifyLevelChanged('match-1');

    expect(dispatchMock).not.toHaveBeenCalled();
  });
});
