import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { EventService } from '../event.service';
import {
  notifyEventRegistration,
  notifyEventCancellation,
  notifyEventPromotion,
} from '../../../email/notifications';
import { PackageService } from '../../caisse/package.service';
import { StripeService } from '../../caisse/stripe.service';
import { RefundService } from '../../caisse/refund.service';
import { groupChatService } from '../../chat/groupChat.service';

// Pas d'envoi d'email réel pendant les tests : la couche notifications est mockée.
jest.mock('../../../email/notifications');
// Synchro best-effort du groupe de chat : mockée pour tout le fichier (les 5 points wired
// l'appellent désormais inconditionnellement). Les 4 fonctions DOIVENT résoudre une Promise
// (pas un simple jest.fn() qui renvoie undefined) car le code de prod fait
// `groupChatService.syncX(...).catch(...)` — un retour undefined ferait planter TOUT test qui
// exerce adminPromoteRegistration/adminRemoveRegistration/updateEvent/chargePromotedRegistration,
// même les tests pré-existants qui n'ont rien à voir avec le chat.
jest.mock('../../chat/groupChat.service', () => ({
  groupChatService: {
    syncPromotion: jest.fn().mockResolvedValue(undefined),
    syncRemoval: jest.fn().mockResolvedValue(undefined),
    syncCancellation: jest.fn().mockResolvedValue(undefined),
    syncHost: jest.fn().mockResolvedValue(undefined),
  },
}));

const releaseCourtBlocksMock = jest.fn().mockResolvedValue({ released: 0 });
const extendSeriesCourtBlocksMock = jest.fn().mockResolvedValue({ extended: [] });
const cancelSeriesCourtBlocksMock = jest.fn().mockResolvedValue({ cancelledSeries: 0 });
const excludeSeriesCourtBlocksPeriodMock = jest.fn().mockResolvedValue(undefined);
jest.mock('../../reservation/courtBlock.service', () => ({
  courtBlockService: {
    releaseCourtBlocks: (...a: unknown[]) => releaseCourtBlocksMock(...a),
    extendSeriesCourtBlocks: (...a: unknown[]) => extendSeriesCourtBlocksMock(...a),
    cancelSeriesCourtBlocks: (...a: unknown[]) => cancelSeriesCourtBlocksMock(...a),
    excludeSeriesCourtBlocksPeriod: (...a: unknown[]) => excludeSeriesCourtBlocksPeriodMock(...a),
  },
}));

const FUTURE = new Date(Date.now() + 86_400_000); // +24h

function event(overrides: Record<string, unknown> = {}) {
  return { id: 'e1', clubId: 'club-demo', status: 'PUBLISHED', registrationDeadline: FUTURE, capacity: 12, memberOnly: true, requirePrepayment: false, price: null, ...overrides };
}

/** Chemin nominal : membre ACTIVE, transaction passthrough, pas d'inscription existante. */
function mockHappyPath() {
  prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE' } as any);
  prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
  prismaMock.$queryRaw.mockResolvedValue([] as any);
  prismaMock.eventRegistration.findUnique.mockResolvedValue(null as any);
}

describe('EventService.register', () => {
  let service: EventService;
  beforeEach(() => { service = new EventService(); });

  it('crée une inscription CONFIRMED quand il reste des places', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(event({ capacity: 12 }) as any);
    mockHappyPath();
    prismaMock.eventRegistration.count.mockResolvedValue(3 as any);
    prismaMock.eventRegistration.create.mockResolvedValue({ id: 'r1', status: 'CONFIRMED' } as any);

    const result = await service.register('e1', 'user-1');

    expect(prismaMock.eventRegistration.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ eventId: 'e1', userId: 'user-1', status: 'CONFIRMED' }) }),
    );
    expect(result.registration.status).toBe('CONFIRMED');
  });

  it('place en WAITLISTED quand l événement est complet', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(event({ capacity: 12 }) as any);
    mockHappyPath();
    prismaMock.eventRegistration.count.mockResolvedValue(12 as any);
    prismaMock.eventRegistration.create.mockResolvedValue({ id: 'r1', status: 'WAITLISTED' } as any);

    await service.register('e1', 'user-1');

    expect(prismaMock.eventRegistration.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'WAITLISTED' }) }),
    );
  });

  it('CONFIRMED sans limite de places (capacity null)', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(event({ capacity: null }) as any);
    mockHappyPath();
    prismaMock.eventRegistration.count.mockResolvedValue(999 as any);
    prismaMock.eventRegistration.create.mockResolvedValue({ id: 'r1', status: 'CONFIRMED' } as any);

    await service.register('e1', 'user-1');

    expect(prismaMock.eventRegistration.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'CONFIRMED' }) }),
    );
  });

  it('réinscription après annulation : met à jour la ligne, createdAt repart à maintenant', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(event() as any);
    mockHappyPath();
    prismaMock.eventRegistration.findUnique.mockResolvedValue({ id: 'r-old', status: 'CANCELLED' } as any);
    prismaMock.eventRegistration.count.mockResolvedValue(0 as any);
    prismaMock.eventRegistration.update.mockResolvedValue({ id: 'r-old', status: 'CONFIRMED' } as any);

    await service.register('e1', 'user-1');

    expect(prismaMock.eventRegistration.create).not.toHaveBeenCalled();
    expect(prismaMock.eventRegistration.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'r-old' },
      data: expect.objectContaining({ status: 'CONFIRMED', cancelledAt: null, createdAt: expect.any(Date) }),
    }));
  });

  it('lève ALREADY_REGISTERED si une inscription active existe', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(event() as any);
    mockHappyPath();
    prismaMock.eventRegistration.findUnique.mockResolvedValue({ id: 'r1', status: 'WAITLISTED' } as any);
    await expect(service.register('e1', 'user-1')).rejects.toThrow('ALREADY_REGISTERED');
  });

  it('lève EVENT_NOT_OPEN si DRAFT', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(event({ status: 'DRAFT' }) as any);
    await expect(service.register('e1', 'user-1')).rejects.toThrow('EVENT_NOT_OPEN');
  });

  it('lève REGISTRATION_CLOSED après la deadline', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(event({ registrationDeadline: new Date(Date.now() - 1000) }) as any);
    await expect(service.register('e1', 'user-1')).rejects.toThrow('REGISTRATION_CLOSED');
  });

  it('lève EVENT_NOT_FOUND si inconnu', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(null as any);
    await expect(service.register('ghost', 'user-1')).rejects.toThrow('EVENT_NOT_FOUND');
  });

  it('memberOnly : lève MEMBERSHIP_REQUIRED pour un non-membre', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(event({ memberOnly: true }) as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
    await expect(service.register('e1', 'user-1')).rejects.toThrow('MEMBERSHIP_REQUIRED');
  });

  it('événement ouvert : un non-membre peut s inscrire', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(event({ memberOnly: false }) as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.eventRegistration.findUnique.mockResolvedValue(null as any);
    prismaMock.eventRegistration.count.mockResolvedValue(0 as any);
    prismaMock.eventRegistration.create.mockResolvedValue({ id: 'r1', status: 'CONFIRMED' } as any);

    await expect(service.register('e1', 'user-1')).resolves.toMatchObject({ registration: { status: 'CONFIRMED' } });
  });

  it('un membre BLOCKED est refusé même sur un événement ouvert', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(event({ memberOnly: false }) as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'BLOCKED' } as any);
    await expect(service.register('e1', 'user-1')).rejects.toThrow('MEMBERSHIP_BLOCKED');
  });
});

describe('EventService.register — paiement', () => {
  let service: EventService;
  beforeEach(() => { jest.clearAllMocks(); service = new EventService(); });

  it('épreuve payante + place dispo → CONFIRMED + DUE + paymentDeadline, mode payment, pas de notif', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(event({ capacity: 12, requirePrepayment: true, price: 15 }) as any);
    mockHappyPath();
    prismaMock.eventRegistration.count.mockResolvedValue(3 as any);
    prismaMock.eventRegistration.create.mockResolvedValue({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'DUE' } as any);

    const res = await service.register('e1', 'user-1');

    expect(prismaMock.eventRegistration.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'CONFIRMED', paymentStatus: 'DUE', paymentDeadline: expect.any(Date) }) }),
    );
    expect(res.payment).toEqual({ mode: 'payment' });
    expect(notifyEventRegistration).not.toHaveBeenCalled();
  });

  it("épreuve payante + complet → WAITLISTED + DUE (deadline null), mode setup, notif liste d'attente", async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(event({ capacity: 12, requirePrepayment: true, price: 15 }) as any);
    mockHappyPath();
    prismaMock.eventRegistration.count.mockResolvedValue(12 as any);
    prismaMock.eventRegistration.create.mockResolvedValue({ id: 'r1', status: 'WAITLISTED', paymentStatus: 'DUE' } as any);

    const res = await service.register('e1', 'user-1');

    expect(prismaMock.eventRegistration.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'WAITLISTED', paymentStatus: 'DUE', paymentDeadline: null }) }),
    );
    expect(res.payment).toEqual({ mode: 'setup' });
    expect(notifyEventRegistration).toHaveBeenCalledWith('r1');
  });

  it('épreuve gratuite → payment null, notif immédiate', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(event({ capacity: 12 }) as any);
    mockHappyPath();
    prismaMock.eventRegistration.count.mockResolvedValue(0 as any);
    prismaMock.eventRegistration.create.mockResolvedValue({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'NONE' } as any);

    const res = await service.register('e1', 'user-1');
    expect(res.payment).toBeNull();
    expect(notifyEventRegistration).toHaveBeenCalledWith('r1');
  });

  it('réinscription payante CONFIRMED → paymentStatus DUE + paymentDeadline sur l update', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(event({ capacity: 12, requirePrepayment: true, price: 10 }) as any);
    mockHappyPath();
    prismaMock.eventRegistration.findUnique.mockResolvedValue({ id: 'r-old', status: 'CANCELLED' } as any);
    prismaMock.eventRegistration.count.mockResolvedValue(0 as any);
    prismaMock.eventRegistration.update.mockResolvedValue({ id: 'r-old', status: 'CONFIRMED', paymentStatus: 'DUE' } as any);

    const res = await service.register('e1', 'user-1');

    expect(prismaMock.eventRegistration.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'r-old' },
      data: expect.objectContaining({ paymentStatus: 'DUE', paymentDeadline: expect.any(Date) }),
    }));
    expect(res.payment).toEqual({ mode: 'payment' });
  });
});

describe('EventService.cancelRegistration', () => {
  let service: EventService;
  beforeEach(() => {
    service = new EventService();
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
  });

  it('annule une inscription CONFIRMED et promeut le 1er WAITLISTED', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(event() as any);
    prismaMock.eventRegistration.findFirst
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED' } as any)   // ma ligne active
      .mockResolvedValueOnce({ id: 'r-wait' } as any);                   // 1er en attente
    prismaMock.eventRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED' } as any);

    await service.cancelRegistration('e1', 'user-1');

    expect(prismaMock.eventRegistration.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'r1' }, data: expect.objectContaining({ status: 'CANCELLED' }),
    }));
    expect(prismaMock.eventRegistration.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'r-wait' }, data: { status: 'CONFIRMED' },
    }));
  });

  it('annule une WAITLISTED sans promotion', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(event() as any);
    prismaMock.eventRegistration.findFirst.mockResolvedValueOnce({ id: 'r1', status: 'WAITLISTED' } as any);
    prismaMock.eventRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED' } as any);

    await service.cancelRegistration('e1', 'user-1');

    expect(prismaMock.eventRegistration.update).toHaveBeenCalledTimes(1);
  });

  it('lève REGISTRATION_LOCKED après la deadline', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(event({ registrationDeadline: new Date(Date.now() - 1000) }) as any);
    await expect(service.cancelRegistration('e1', 'user-1')).rejects.toThrow('REGISTRATION_LOCKED');
  });

  it('lève REGISTRATION_NOT_FOUND sans inscription active', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(event() as any);
    prismaMock.eventRegistration.findFirst.mockResolvedValue(null as any);
    await expect(service.cancelRegistration('e1', 'user-1')).rejects.toThrow('REGISTRATION_NOT_FOUND');
  });
});

describe('EventService lectures', () => {
  let service: EventService;
  beforeEach(() => { service = new EventService(); });

  it('listPublicByClubSlug : PUBLISHED seulement, avec compteurs', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE' } as any);
    prismaMock.clubEvent.findMany.mockResolvedValue([
      { id: 'e1', clubSport: { sport: { key: 'padel', name: 'Padel' } } },
      { id: 'e2', clubSport: null },
    ] as any);
    (prismaMock.eventRegistration.groupBy as jest.Mock).mockResolvedValue([
      { eventId: 'e1', status: 'CONFIRMED', _count: { _all: 4 } },
      { eventId: 'e1', status: 'WAITLISTED', _count: { _all: 2 } },
    ] as any);

    const out = await service.listPublicByClubSlug('club-demo');

    expect(prismaMock.clubEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { clubId: 'club-demo', status: 'PUBLISHED' },
    }));
    expect(out[0]).toMatchObject({ id: 'e1', confirmedCount: 4, waitlistCount: 2, sport: { key: 'padel', name: 'Padel' } });
    expect(out[1]).toMatchObject({ id: 'e2', confirmedCount: 0, waitlistCount: 0, sport: null });
    expect((out[0] as Record<string, unknown>).clubSport).toBeUndefined();
  });

  // `include:` répand toutes les colonnes du modèle : sans retrait explicite, organizerUserId
  // partirait dans la liste publique des animations du club. Aucun organisateur n'est exposé
  // ici (pas même son nom) — cette liste doit simplement cesser de transporter l'identifiant.
  it('listPublicByClubSlug : ne transporte jamais organizerUserId', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', status: 'ACTIVE' } as any);
    prismaMock.clubEvent.findMany.mockResolvedValue([
      { id: 'e1', organizerUserId: 'u1', clubSport: { sport: { key: 'padel', name: 'Padel' } } },
    ] as any);
    (prismaMock.eventRegistration.groupBy as jest.Mock).mockResolvedValue([] as any);

    const out = await service.listPublicByClubSlug('club-demo');

    expect(out[0]).toMatchObject({ id: 'e1', sport: { key: 'padel', name: 'Padel' } });
    // `in` plutôt que toBeUndefined : la propriété doit être ABSENTE, pas valoir undefined.
    expect('organizerUserId' in (out[0] as object)).toBe(false);
  });

  it('getById : masque les DRAFT', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue({ id: 'e1', status: 'DRAFT' } as any);
    await expect(service.getById('e1')).rejects.toThrow('EVENT_NOT_FOUND');
  });

  it('getById : expose le sport (aplati, null si clubSport absent)', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue({
      id: 'e1', status: 'PUBLISHED',
      // Colonnes non-nullables lues par le hash de la carte OG (cardVersion).
      name: 'Stage', kind: 'STAGE', capacity: 10,
      startTime: new Date('2026-08-02T18:00:00Z'), endTime: null,
      registrationDeadline: new Date('2026-08-01T10:00:00Z'),
      club: { slug: 'demo', name: 'Demo', timezone: 'Europe/Paris', accentColor: '#096aca' },
      clubSport: { sport: { key: 'tennis', name: 'Tennis' } },
    } as any);
    (prismaMock.eventRegistration.groupBy as jest.Mock).mockResolvedValue([] as any);

    const out = await service.getById('e1');

    expect(out.sport).toEqual({ key: 'tennis', name: 'Tennis' });
    expect((out as Record<string, unknown>).clubSport).toBeUndefined();
  });

  it('listParticipants : masque les DRAFT', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue({ status: 'DRAFT' } as any);
    await expect(service.listParticipants('e1')).rejects.toThrow('EVENT_NOT_FOUND');
  });

  it('listParticipants : inscrits actifs (noms + avatar, jamais l e-mail)', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue({ status: 'PUBLISHED', clubSport: null } as any);
    prismaMock.eventRegistration.findMany.mockResolvedValue([
      { id: 'r1', status: 'CONFIRMED', userId: 'user-a', user: { firstName: 'A', lastName: 'A', avatarUrl: '/uploads/avatars/a.jpg' } },
    ] as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-padel' } as any);
    prismaMock.playerRating.findMany.mockResolvedValue([] as any);
    const out = await service.listParticipants('e1');
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ status: 'CONFIRMED', user: { firstName: 'A', avatarUrl: '/uploads/avatars/a.jpg' } });
    // userId additif (entrée « Envoyer un message » côté front) — l'e-mail reste absent
    expect(out[0].userId).toBe('user-a');
    const args = (prismaMock.eventRegistration.findMany.mock.calls[0][0] as any);
    expect(args.select.user.select).toEqual({ firstName: true, lastName: true, avatarUrl: true });
    expect(args.orderBy).toEqual([{ status: 'asc' }, { createdAt: 'asc' }]);
  });

  it('listParticipants enrichit les entrées avec level (UserLevel ou null)', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue({ status: 'PUBLISHED', clubSport: { sport: { key: 'padel' } } } as any);
    prismaMock.eventRegistration.findMany.mockResolvedValue([
      { id: 'r1', status: 'CONFIRMED', userId: 'user-a', user: { firstName: 'A', lastName: 'A', avatarUrl: null } },
      { id: 'r2', status: 'CONFIRMED', userId: 'user-b', user: { firstName: 'B', lastName: 'B', avatarUrl: null } },
    ] as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-padel' } as any);
    prismaMock.playerRating.findMany.mockResolvedValue([
      { userId: 'user-a', displayLevel: 5, rd: 350, isProvisional: true },
    ] as any);

    const out = await service.listParticipants('e1');

    expect(out[0].level).toEqual({ level: 5, tier: expect.any(String), isProvisional: true, reliability: 50 });
    expect(out[1].level).toBeNull();
    // userId exposé (additif depuis la messagerie 1-à-1 — bouton « Envoyer un message »)
    expect(out[0].userId).toBe('user-a');
  });

  it('listParticipants AVEC sport : niveaux calculés pour le sport de l event', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue({ status: 'PUBLISHED', clubSport: { sport: { key: 'tennis' } } } as any);
    prismaMock.eventRegistration.findMany.mockResolvedValue([
      { id: 'r1', status: 'CONFIRMED', userId: 'user-a', user: { firstName: 'A', lastName: 'A', avatarUrl: null } },
    ] as any);
    prismaMock.sport.findUnique.mockResolvedValue({ id: 'sport-tennis' } as any);
    prismaMock.playerRating.findMany.mockResolvedValue([
      { userId: 'user-a', displayLevel: 3, rd: 80, isProvisional: false },
    ] as any);

    const out = await service.listParticipants('e1');

    expect(out[0].level).toEqual({ level: 3, tier: expect.any(String), isProvisional: false, reliability: 93 });
    // doit avoir appelé getLevelsForUsers avec le sport de l event (tennis)
    expect(prismaMock.sport.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ key: 'tennis' }),
    }));
  });

  it('listParticipants SANS sport : aucun niveau, getLevelsForUsers pas appelé', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue({ status: 'PUBLISHED', clubSport: null } as any);
    prismaMock.eventRegistration.findMany.mockResolvedValue([
      { id: 'r1', status: 'CONFIRMED', userId: 'user-a', user: { firstName: 'A', lastName: 'A', avatarUrl: null } },
    ] as any);

    const out = await service.listParticipants('e1');

    expect(out[0].level).toBeNull();
    // sport.findUnique ne doit PAS être appelé (on ne calcule pas de niveau)
    expect(prismaMock.sport.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.playerRating.findMany).not.toHaveBeenCalled();
  });

  it('listUserRegistrations : inscriptions actives avec event + club + sport aplati', async () => {
    prismaMock.eventRegistration.findMany.mockResolvedValue([
      { id: 'r1', status: 'CONFIRMED', event: { id: 'e1', club: { slug: 'demo', name: 'Demo', timezone: 'Europe/Paris' }, clubSport: { sport: { key: 'padel', name: 'Padel' } } } },
    ] as any);
    const out = await service.listUserRegistrations('user-1');
    expect(prismaMock.eventRegistration.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'user-1', status: { not: 'CANCELLED' } },
    }));
    expect(out).toHaveLength(1);
    expect(out[0].event.sport).toEqual({ key: 'padel', name: 'Padel' });
    expect((out[0].event as Record<string, unknown>).clubSport).toBeUndefined();
  });

  it('listUserRegistrations demande accentColor du club (marqueur multi-clubs)', async () => {
    prismaMock.eventRegistration.findMany.mockResolvedValue([
      { id: 'r1', status: 'CONFIRMED', event: { id: 'e1', club: { slug: 'demo', name: 'Demo', timezone: 'Europe/Paris', accentColor: '#34b27b' }, clubSport: null } },
    ] as any);

    const out = await service.listUserRegistrations('user-1');

    expect((out[0].event.club as Record<string, unknown>).accentColor).toBe('#34b27b');
    const calls = (prismaMock.eventRegistration.findMany as jest.Mock).mock.calls;
    const args = calls[calls.length - 1][0] as any;
    expect(args.include.event.include.club.select.accentColor).toBe(true);
  });

  // Même piège que listPublicByClubSlug, une couche plus bas : « mes inscriptions » fait un
  // `include: { event: { include: ... } }`, donc l'event entier — organizerUserId compris.
  it('listUserRegistrations : l event renvoyé ne transporte jamais organizerUserId', async () => {
    prismaMock.eventRegistration.findMany.mockResolvedValue([
      { id: 'r1', status: 'CONFIRMED', event: { id: 'e1', organizerUserId: 'u1', club: { slug: 'demo', name: 'Demo', timezone: 'Europe/Paris' }, clubSport: { sport: { key: 'padel', name: 'Padel' } } } },
    ] as any);

    const out = await service.listUserRegistrations('user-1');

    expect(out[0].event).toMatchObject({ id: 'e1', sport: { key: 'padel', name: 'Padel' } });
    expect('organizerUserId' in (out[0].event as object)).toBe(false);
  });
});

describe('EventService.getById — organisateur', () => {
  const base = {
    id: 'e1', clubId: 'club-demo', status: 'PUBLISHED', name: 'Soirée paella',
    registrationDeadline: new Date('2026-08-01T10:00:00Z'), organizerUserId: 'u1',
    // Colonnes non-nullables lues par le hash de la carte OG (cardVersion).
    kind: 'SOIREE', capacity: 40,
    startTime: new Date('2026-08-02T18:00:00Z'), endTime: null,
    club: { slug: 'padel-arena-paris', name: 'Padel Arena Paris', timezone: 'Europe/Paris', accentColor: '#096aca' },
    clubSport: null,
  };

  // getById passe par withCounts, qui interroge eventRegistration.groupBy (par eventId+status).
  beforeEach(() => {
    (prismaMock.eventRegistration.groupBy as jest.Mock).mockResolvedValue([] as any);
  });

  it('projette { name, contactable } et n’expose jamais organizerUserId', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue({
      ...base,
      organizer: {
        firstName: 'Léa', lastName: 'Girard',
        clubMemberships: [{ clubId: 'club-demo', status: 'ACTIVE', isOrganizer: true, refereeContactPolicy: 'ALWAYS' }],
      },
    } as any);
    const res: any = await new EventService().getById('e1');
    expect(res.organizer).toEqual({ name: 'Léa Girard', contactable: true });
    expect(res.organizerUserId).toBeUndefined();
    expect('organizerUserId' in res).toBe(false);
  });

  it('contactable = false quand la facette a été décochée après la désignation', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue({
      ...base,
      organizer: {
        firstName: 'Léa', lastName: 'Girard',
        clubMemberships: [{ clubId: 'club-demo', status: 'ACTIVE', isOrganizer: false, refereeContactPolicy: 'ALWAYS' }],
      },
    } as any);
    const res: any = await new EventService().getById('e1');
    expect(res.organizer).toEqual({ name: 'Léa Girard', contactable: false });
  });

  it('organizer = null quand aucun organisateur n’est désigné', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue({ ...base, organizerUserId: null, organizer: null } as any);
    const res: any = await new EventService().getById('e1');
    expect(res.organizer).toBeNull();
    expect(res.organizerUserId).toBeUndefined();
    expect('organizerUserId' in res).toBe(false);
  });
});

describe('EventService admin', () => {
  let service: EventService;
  beforeEach(() => { service = new EventService(); });

  const validInput = {
    name: 'Mêlée du vendredi', kind: 'MELEE' as const,
    startTime: FUTURE.toISOString(), registrationDeadline: FUTURE.toISOString(),
    capacity: 12, price: 10, memberOnly: true,
  };

  it('createEvent : crée avec les champs normalisés', async () => {
    prismaMock.clubEvent.create.mockResolvedValue({ id: 'e1' } as any);
    await service.createEvent('club-demo', validInput);
    expect(prismaMock.clubEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ clubId: 'club-demo', name: 'Mêlée du vendredi', kind: 'MELEE', capacity: 12, memberOnly: true }),
    }));
  });

  it('createEvent : refuse un kind inconnu', async () => {
    await expect(service.createEvent('club-demo', { ...validInput, kind: 'KARAOKE' as never }))
      .rejects.toThrow('VALIDATION_ERROR');
  });

  it('createEvent : refuse capacity < 1 et price < 0', async () => {
    await expect(service.createEvent('club-demo', { ...validInput, capacity: 0 })).rejects.toThrow('VALIDATION_ERROR');
    await expect(service.createEvent('club-demo', { ...validInput, price: -1 })).rejects.toThrow('VALIDATION_ERROR');
  });

  it('updateEvent : refuse un event d un autre club', async () => {
    prismaMock.clubEvent.findFirst.mockResolvedValue(null as any);
    await expect(service.updateEvent('e1', 'autre-club', { name: 'X' })).rejects.toThrow('EVENT_NOT_FOUND');
  });

  it('deleteEvent : refuse s il reste des inscriptions actives', async () => {
    prismaMock.clubEvent.findFirst.mockResolvedValue({ id: 'e1' } as any);
    prismaMock.eventRegistration.count.mockResolvedValue(3 as any);
    await expect(service.deleteEvent('e1', 'club-demo')).rejects.toThrow('HAS_REGISTRATIONS');
  });

  it('createEvent : accepte clubSportId valide appartenant au club', async () => {
    prismaMock.clubSport.findFirst.mockResolvedValue({ id: 'cs1' } as any);
    prismaMock.clubEvent.create.mockResolvedValue({ id: 'e1' } as any);
    await service.createEvent('club-demo', { ...validInput, clubSportId: 'cs1' });
    expect(prismaMock.clubSport.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'cs1', clubId: 'club-demo' }),
    }));
    expect(prismaMock.clubEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ clubSportId: 'cs1' }),
    }));
  });

  it('createEvent : refuse un clubSportId qui n appartient pas au club', async () => {
    prismaMock.clubSport.findFirst.mockResolvedValue(null as any);
    await expect(service.createEvent('club-demo', { ...validInput, clubSportId: 'cs-autre' }))
      .rejects.toThrow('VALIDATION_ERROR');
  });

  it('createEvent : accepte clubSportId null (pas de sport)', async () => {
    prismaMock.clubEvent.create.mockResolvedValue({ id: 'e1' } as any);
    await service.createEvent('club-demo', { ...validInput, clubSportId: null });
    // pas de vérification clubSport
    expect(prismaMock.clubSport.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.clubEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ clubSportId: null }),
    }));
  });

  it('updateEvent : accepte clubSportId valide appartenant au club', async () => {
    prismaMock.clubEvent.findFirst.mockResolvedValue({ id: 'e1', status: 'PUBLISHED', price: null, requirePrepayment: false } as any);
    prismaMock.clubSport.findFirst.mockResolvedValue({ id: 'cs1' } as any);
    prismaMock.clubEvent.update.mockResolvedValue({ id: 'e1' } as any);
    await service.updateEvent('e1', 'club-demo', { clubSportId: 'cs1' });
    expect(prismaMock.clubSport.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'cs1', clubId: 'club-demo' }),
    }));
    expect(prismaMock.clubEvent.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ clubSportId: 'cs1' }),
    }));
  });

  it('updateEvent : refuse un clubSportId qui n appartient pas au club', async () => {
    prismaMock.clubEvent.findFirst.mockResolvedValue({ id: 'e1', status: 'PUBLISHED', price: null, requirePrepayment: false } as any);
    prismaMock.clubSport.findFirst.mockResolvedValue(null as any);
    await expect(service.updateEvent('e1', 'club-demo', { clubSportId: 'cs-autre' }))
      .rejects.toThrow('VALIDATION_ERROR');
  });

  it('updateEvent : accepte clubSportId null pour retirer le sport', async () => {
    prismaMock.clubEvent.findFirst.mockResolvedValue({ id: 'e1', status: 'PUBLISHED', price: null, requirePrepayment: false } as any);
    prismaMock.clubEvent.update.mockResolvedValue({ id: 'e1' } as any);
    await service.updateEvent('e1', 'club-demo', { clubSportId: null });
    expect(prismaMock.clubSport.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.clubEvent.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ clubSportId: null }),
    }));
  });

  it('adminRemoveRegistration : annule et promeut sous verrou', async () => {
    prismaMock.eventRegistration.findFirst
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED' } as any)  // appartenance au club
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED' } as any)  // relecture sous verrou
      .mockResolvedValueOnce(null as any);                              // pas de WAITLISTED
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.eventRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED' } as any);

    const out = await service.adminRemoveRegistration('e1', 'r1', 'club-demo');
    expect(out.status).toBe('CANCELLED');
  });
});

describe('EventService — notifications email', () => {
  let service: EventService;
  beforeEach(() => { jest.clearAllMocks(); service = new EventService(); });

  it('register déclenche la notification d inscription avec l id créé', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(event() as any);
    mockHappyPath();
    prismaMock.eventRegistration.count.mockResolvedValue(0 as any);
    prismaMock.eventRegistration.create.mockResolvedValue({ id: 'r-new', status: 'CONFIRMED' } as any);

    await service.register('e1', 'user-1');

    expect(notifyEventRegistration).toHaveBeenCalledWith('r-new');
  });

  it('cancelRegistration notifie la désinscription ET la promotion du 1er en attente', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(event() as any);
    prismaMock.eventRegistration.findFirst
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED' } as any)
      .mockResolvedValueOnce({ id: 'r-wait' } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.eventRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED' } as any);

    await service.cancelRegistration('e1', 'user-1');

    expect(notifyEventCancellation).toHaveBeenCalledWith('r1');
    expect(notifyEventPromotion).toHaveBeenCalledWith('r-wait');
  });

  it('une erreur d envoi d email ne fait pas échouer l inscription', async () => {
    (notifyEventRegistration as jest.Mock).mockRejectedValueOnce(new Error('SMTP down'));
    prismaMock.clubEvent.findUnique.mockResolvedValue(event() as any);
    mockHappyPath();
    prismaMock.eventRegistration.count.mockResolvedValue(0 as any);
    prismaMock.eventRegistration.create.mockResolvedValue({ id: 'r-new', status: 'CONFIRMED' } as any);

    await expect(service.register('e1', 'user-1')).resolves.toMatchObject({ registration: { id: 'r-new' } });
  });
});

describe('EventService.updateEvent — garde-fou paiement', () => {
  it('refuse requirePrepayment=true si Stripe pas ACTIVE', async () => {
    prismaMock.clubEvent.findFirst.mockResolvedValue({ id: 'e1', status: 'PUBLISHED', price: 15, requirePrepayment: false } as any);
    prismaMock.club.findUnique.mockResolvedValue({ stripeAccountStatus: 'NONE' } as any);
    await expect(new EventService().updateEvent('e1', 'club-demo', { requirePrepayment: true }))
      .rejects.toThrow('ONLINE_PAYMENT_NOT_ENABLED');
  });

  it('refuse requirePrepayment=true si price < 0,50 €', async () => {
    prismaMock.clubEvent.findFirst.mockResolvedValue({ id: 'e1', status: 'PUBLISHED', price: 0, requirePrepayment: false } as any);
    prismaMock.club.findUnique.mockResolvedValue({ stripeAccountStatus: 'ACTIVE' } as any);
    await expect(new EventService().updateEvent('e1', 'club-demo', { requirePrepayment: true }))
      .rejects.toThrow('ONLINE_PAYMENT_NOT_ENABLED');
  });

  it('accepte requirePrepayment=true si Stripe ACTIVE + montant OK + socle légal complet', async () => {
    prismaMock.clubEvent.findFirst.mockResolvedValue({ id: 'e1', status: 'PUBLISHED', price: 15, requirePrepayment: false } as any);
    prismaMock.club.findUnique.mockResolvedValue({
      stripeAccountStatus: 'ACTIVE',
      legalEntityName: 'Arena SAS', legalForm: 'SAS', siret: '123', legalRepresentative: 'Cam',
      legalEmail: 'c@a.fr', legalPhone: '01', mediatorName: 'CM2C',
    } as any);
    prismaMock.clubEvent.update.mockResolvedValue({ id: 'e1' } as any);
    await expect(new EventService().updateEvent('e1', 'club-demo', { requirePrepayment: true })).resolves.toBeTruthy();
  });

  it('refuse requirePrepayment=true si Stripe ACTIVE mais le socle légal est incomplet', async () => {
    prismaMock.clubEvent.findFirst.mockResolvedValue({ id: 'e1', status: 'PUBLISHED', price: 15, requirePrepayment: false } as any);
    prismaMock.club.findUnique.mockResolvedValue({ stripeAccountStatus: 'ACTIVE' } as any); // aucun champ légal
    await expect(new EventService().updateEvent('e1', 'club-demo', { requirePrepayment: true }))
      .rejects.toThrow('ONLINE_PAYMENT_NOT_ENABLED');
  });

  it('annuler un event dont requirePrepayment=true reste possible même si le socle légal est incomplet', async () => {
    prismaMock.clubEvent.findFirst.mockResolvedValue({ id: 'e1', status: 'PUBLISHED', price: 15, requirePrepayment: true } as any);
    prismaMock.clubEvent.update.mockResolvedValue({ id: 'e1', status: 'CANCELLED' } as any);
    prismaMock.eventRegistration.findMany.mockResolvedValue([]);
    // pas de mock club.findUnique du tout ici — la coupure ne doit JAMAIS être atteinte pour une annulation
    await expect(new EventService().updateEvent('e1', 'club-demo', { status: 'CANCELLED' })).resolves.toBeTruthy();
    expect(prismaMock.club.findUnique).not.toHaveBeenCalled();
  });
});

describe('EventService.confirmRegistrationPayment', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(PackageService, 'nextReceiptNo').mockResolvedValue(1 as any);
  });

  it('DUE → PAID, crée un Payment ONLINE et notifie', async () => {
    prismaMock.eventRegistration.findUnique
      .mockResolvedValueOnce({
        id: 'r1', paymentStatus: 'DUE', userId: 'user-1', event: { clubId: 'club-demo', price: 15 },
      } as any)
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'PAID' } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.eventRegistration.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.payment.create.mockResolvedValue({ id: 'pay1' } as any);

    await new EventService().confirmRegistrationPayment('r1', { stripePaymentIntentId: 'pi_1' });

    expect(prismaMock.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ eventRegistrationId: 'r1', method: 'ONLINE', status: 'CAPTURED', stripePaymentIntentId: 'pi_1' }) }),
    );
    expect(notifyEventRegistration).toHaveBeenCalledWith('r1');
  });

  it('idempotent : si déjà PAID, ne recrée pas de Payment', async () => {
    prismaMock.eventRegistration.findUnique.mockResolvedValue({
      id: 'r1', paymentStatus: 'PAID', userId: 'user-1', event: { clubId: 'club-demo', price: 15 },
    } as any);
    await new EventService().confirmRegistrationPayment('r1', { stripePaymentIntentId: 'pi_1' });
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
  });
});

// Même garde que côté tournoi : `confirmRegistrationPayment` fait confiance à son appelant
// (sûre uniquement depuis le webhook signé). Le chemin CLIENT doit tout revérifier.
describe('EventService.confirmRegistrationPaymentFromClient', () => {
  const svc = () => new EventService();

  /** Inscription DUE de 15 €, joueur « user-1 », club avec compte connecté. */
  function mockDueRegistration(overrides: Record<string, unknown> = {}) {
    prismaMock.eventRegistration.findUnique.mockResolvedValue({
      id: 'r1', paymentStatus: 'DUE', userId: 'user-1',
      event: { clubId: 'club-demo', price: 15, club: { stripeAccountId: 'acct_1' } },
      ...overrides,
    } as any);
  }

  /** PaymentIntent nominal : réussi, désignant r1 chez club-demo, 15 € encaissés. */
  function mockRetrievedIntent(overrides: Record<string, unknown> = {}) {
    return jest.spyOn(StripeService.prototype, 'retrievePaymentIntent').mockResolvedValue({
      id: 'pi_1', status: 'succeeded', amount: 1500, amount_received: 1500,
      metadata: { eventRegistrationId: 'r1', clubId: 'club-demo' },
      ...overrides,
    } as any);
  }

  beforeEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
    jest.spyOn(PackageService, 'nextReceiptNo').mockResolvedValue(1 as any);
  });

  it('refuse un identifiant de PaymentIntent inventé (jamais encaissé chez Stripe)', async () => {
    mockDueRegistration();
    jest.spyOn(StripeService.prototype, 'retrievePaymentIntent')
      .mockRejectedValue(new Error('No such payment_intent'));

    await expect(svc().confirmRegistrationPaymentFromClient('r1', 'user-1', 'pi_inventé'))
      .rejects.toThrow();
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
    expect(prismaMock.eventRegistration.updateMany).not.toHaveBeenCalled();
  });

  it('refuse un PaymentIntent non abouti', async () => {
    mockDueRegistration();
    mockRetrievedIntent({ status: 'requires_payment_method' });

    await expect(svc().confirmRegistrationPaymentFromClient('r1', 'user-1', 'pi_1'))
      .rejects.toThrow('NOT_PAYABLE');
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
  });

  it('refuse un PaymentIntent qui désigne une AUTRE inscription', async () => {
    mockDueRegistration();
    mockRetrievedIntent({ metadata: { eventRegistrationId: 'r-autre', clubId: 'club-demo' } });

    await expect(svc().confirmRegistrationPaymentFromClient('r1', 'user-1', 'pi_1'))
      .rejects.toThrow('PAYMENT_INTENT_MISMATCH');
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
  });

  it('refuse un montant encaissé inférieur au prix de l animation', async () => {
    mockDueRegistration();
    mockRetrievedIntent({ amount: 100, amount_received: 100 }); // 1 € pour une place à 15 €

    await expect(svc().confirmRegistrationPaymentFromClient('r1', 'user-1', 'pi_1'))
      .rejects.toThrow('PAYMENT_INTENT_MISMATCH');
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
  });

  it('refuse de confirmer l inscription d un TIERS', async () => {
    mockDueRegistration();
    const retrieve = mockRetrievedIntent();

    await expect(svc().confirmRegistrationPaymentFromClient('r1', 'intrus', 'pi_1'))
      .rejects.toThrow('UNAUTHORIZED');
    expect(retrieve).not.toHaveBeenCalled();
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
  });

  it('refuse si le club n a pas de compte Stripe connecté (rien à vérifier)', async () => {
    mockDueRegistration({
      event: { clubId: 'club-demo', price: 15, club: { stripeAccountId: null } },
    });

    await expect(svc().confirmRegistrationPaymentFromClient('r1', 'user-1', 'pi_1'))
      .rejects.toThrow('STRIPE_NOT_CONFIGURED');
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
  });

  it('accepte un PaymentIntent réellement encaissé pour cette inscription', async () => {
    prismaMock.eventRegistration.findUnique
      .mockResolvedValueOnce({
        id: 'r1', paymentStatus: 'DUE', userId: 'user-1',
        event: { clubId: 'club-demo', price: 15, club: { stripeAccountId: 'acct_1' } },
      } as any)
      .mockResolvedValueOnce({
        id: 'r1', paymentStatus: 'DUE', userId: 'user-1', event: { clubId: 'club-demo', price: 15 },
      } as any)
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'PAID' } as any);
    mockRetrievedIntent();
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.eventRegistration.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.payment.create.mockResolvedValue({ id: 'pay1' } as any);

    await svc().confirmRegistrationPaymentFromClient('r1', 'user-1', 'pi_1');

    expect(prismaMock.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventRegistrationId: 'r1', method: 'ONLINE', status: 'CAPTURED', stripePaymentIntentId: 'pi_1',
        }),
      }),
    );
  });
});

describe('EventService.chargePromotedRegistration', () => {
  beforeEach(() => { jest.clearAllMocks(); });

  const reg = (over: Record<string, unknown> = {}) => ({
    id: 'r1', status: 'CONFIRMED', paymentStatus: 'DUE', userId: 'user-1',
    eventId: 'e1', event: { clubId: 'club-demo', price: 15 }, ...over,
  });

  it('débit OK → PAID + Payment + notif promotion', async () => {
    prismaMock.eventRegistration.findUnique.mockResolvedValue(reg() as any);
    jest.spyOn(StripeService.prototype, 'chargeRegistrationOffSession').mockResolvedValue('pi_ok');
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.eventRegistration.updateMany.mockResolvedValue({ count: 1 } as any);
    jest.spyOn(PackageService, 'nextReceiptNo').mockResolvedValue(1 as any);

    await new EventService().chargePromotedRegistration('r1');

    expect(prismaMock.payment.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ eventRegistrationId: 'r1', stripePaymentIntentId: 'pi_ok' }) }));
    expect(notifyEventPromotion).toHaveBeenCalledWith('r1');
  });

  it('carte refusée → annule la place (CANCELLED, aucun Payment pour r1) et promeut le suivant', async () => {
    prismaMock.eventRegistration.findUnique
      .mockResolvedValueOnce(reg() as any)            // 1er appel : reg à débiter
      .mockResolvedValueOnce(reg({ id: 'r2' }) as any); // récursion sur le suivant promu
    jest.spyOn(StripeService.prototype, 'chargeRegistrationOffSession')
      .mockRejectedValueOnce(new Error('CARD_DECLINED'))
      .mockResolvedValueOnce('pi_ok');
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.eventRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED' } as any);
    prismaMock.eventRegistration.findFirst.mockResolvedValue({ id: 'r2' } as any); // suivant WAITLISTED
    prismaMock.eventRegistration.updateMany.mockResolvedValue({ count: 1 } as any);
    jest.spyOn(PackageService, 'nextReceiptNo').mockResolvedValue(1 as any);

    await new EventService().chargePromotedRegistration('r1');

    // r1 (carte refusée) est passée CANCELLED…
    expect(prismaMock.eventRegistration.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'r1' }, data: expect.objectContaining({ status: 'CANCELLED' }) }),
    );
    // … et aucun Payment n'est persisté pour r1 (seul r2, débité avec succès, en a un).
    expect(prismaMock.payment.create).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ eventRegistrationId: 'r1' }) }),
    );
    expect(prismaMock.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ eventRegistrationId: 'r2', stripePaymentIntentId: 'pi_ok' }) }),
    );
    expect(notifyEventCancellation).toHaveBeenCalledWith('r1');
    // Promotion notifiée exactement une fois (pas de pré-notif avant la récursion).
    expect((notifyEventPromotion as jest.Mock).mock.calls).toEqual([['r2']]);
  });

  // Gap 2 (suite de la revue holistique post-Task 18), miroir event du test tournament : une
  // place CONFIRMED+DUE incluse au groupe à la clôture, dont le débit off-session échoue ensuite
  // (carte refusée), doit aussi en sortir — sinon même fuite « membre fantôme » que
  // releaseExpiredRegistration (gap 1), avec pour déclencheur le refus de carte plutôt que
  // l'expiration du délai de paiement.
  it('carte refusée → appelle syncRemoval pour l’inscrit décliné (gap 2 : cascade de refus)', async () => {
    prismaMock.eventRegistration.findUnique
      .mockResolvedValueOnce(reg({ userId: 'user-1' }) as any)            // 1er appel : reg à débiter (r1, déclinée)
      .mockResolvedValueOnce(reg({ id: 'r2', userId: 'user-2' }) as any); // récursion sur le suivant promu (r2, débité avec succès)
    jest.spyOn(StripeService.prototype, 'chargeRegistrationOffSession')
      .mockRejectedValueOnce(new Error('CARD_DECLINED'))
      .mockResolvedValueOnce('pi_ok');
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.eventRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED', userId: 'user-1' } as any);
    prismaMock.eventRegistration.findFirst.mockResolvedValue({ id: 'r2' } as any); // suivant WAITLISTED
    prismaMock.eventRegistration.updateMany.mockResolvedValue({ count: 1 } as any);
    jest.spyOn(PackageService, 'nextReceiptNo').mockResolvedValue(1 as any);

    await new EventService().chargePromotedRegistration('r1');

    expect(groupChatService.syncRemoval).toHaveBeenCalledWith('event', 'e1', 'user-1');
  });

  it('un rejet de syncRemoval ne fait pas échouer la cascade de refus de carte (best-effort)', async () => {
    prismaMock.eventRegistration.findUnique
      .mockResolvedValueOnce(reg({ userId: 'user-1' }) as any)
      .mockResolvedValueOnce(reg({ id: 'r2', userId: 'user-2' }) as any);
    jest.spyOn(StripeService.prototype, 'chargeRegistrationOffSession')
      .mockRejectedValueOnce(new Error('CARD_DECLINED'))
      .mockResolvedValueOnce('pi_ok');
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.eventRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED', userId: 'user-1' } as any);
    prismaMock.eventRegistration.findFirst.mockResolvedValue({ id: 'r2' } as any);
    prismaMock.eventRegistration.updateMany.mockResolvedValue({ count: 1 } as any);
    jest.spyOn(PackageService, 'nextReceiptNo').mockResolvedValue(1 as any);
    (groupChatService.syncRemoval as jest.Mock).mockRejectedValueOnce(new Error('boom'));

    await expect(new EventService().chargePromotedRegistration('r1')).resolves.toBeUndefined();
  });
});

describe('EventService.adminPromoteRegistration — paiement', () => {
  beforeEach(() => { jest.clearAllMocks(); });

  it('place déjà promue ailleurs (updateMany count 0) → aucun débit Stripe', async () => {
    prismaMock.eventRegistration.findFirst.mockResolvedValue({ id: 'r1', status: 'WAITLISTED' } as any); // findClubRegistration
    prismaMock.clubEvent.findUnique.mockResolvedValue({ requirePrepayment: true } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.eventRegistration.updateMany.mockResolvedValue({ count: 0 } as any); // une autre promotion a gagné
    prismaMock.eventRegistration.findUnique.mockResolvedValue({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'DUE' } as any);
    const chargeSpy = jest.spyOn(StripeService.prototype, 'chargeRegistrationOffSession');

    await new EventService().adminPromoteRegistration('e1', 'r1', 'club-demo');

    expect(chargeSpy).not.toHaveBeenCalled();
  });

  it('promotion payante normale → débit off-session exactement une fois', async () => {
    prismaMock.eventRegistration.findFirst.mockResolvedValue({ id: 'r1', status: 'WAITLISTED' } as any);
    prismaMock.clubEvent.findUnique.mockResolvedValue({ requirePrepayment: true } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.eventRegistration.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.eventRegistration.findUnique
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'DUE', userId: 'user-1', eventId: 'e1', event: { clubId: 'club-demo', price: 15 } } as any)
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'PAID' } as any);
    const chargeSpy = jest.spyOn(StripeService.prototype, 'chargeRegistrationOffSession').mockResolvedValue('pi_ok');
    jest.spyOn(PackageService, 'nextReceiptNo').mockResolvedValue(1 as any);

    await new EventService().adminPromoteRegistration('e1', 'r1', 'club-demo');

    expect(chargeSpy).toHaveBeenCalledTimes(1);
    expect(prismaMock.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ eventRegistrationId: 'r1', stripePaymentIntentId: 'pi_ok' }) }),
    );
  });
});

describe('EventService.cancelRegistration — promotion payante', () => {
  beforeEach(() => { jest.clearAllMocks(); });
  afterEach(() => { jest.restoreAllMocks(); });

  function setupPaidCancel() {
    prismaMock.clubEvent.findUnique.mockResolvedValue({ registrationDeadline: FUTURE, clubId: 'club-demo', requirePrepayment: true } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.eventRegistration.findFirst
      .mockResolvedValueOnce({ id: 'reg-confirmed', status: 'CONFIRMED', paymentStatus: 'NONE' } as any) // inscription du joueur
      .mockResolvedValueOnce({ id: 'reg-waiting' } as any);                                              // 1er en attente promu
    prismaMock.eventRegistration.update.mockResolvedValue({ id: 'reg-confirmed', status: 'CANCELLED' } as any);
  }

  it('notifie la désinscription mais PAS la promotion (déléguée au débit, pas de doublon)', async () => {
    setupPaidCancel();
    const chargeSpy = jest.spyOn(EventService.prototype, 'chargePromotedRegistration').mockResolvedValue(undefined);

    await new EventService().cancelRegistration('e1', 'user-1');

    expect(notifyEventCancellation).toHaveBeenCalledWith('reg-confirmed');
    expect(notifyEventPromotion).not.toHaveBeenCalled(); // la notif promo part du débit réussi
    expect(chargeSpy).toHaveBeenCalledWith('reg-waiting');
  });

  it('un débit qui échoue (post-commit) ne fait pas échouer la désinscription', async () => {
    setupPaidCancel();
    jest.spyOn(EventService.prototype, 'chargePromotedRegistration').mockRejectedValue(new Error('BOOM'));

    await expect(new EventService().cancelRegistration('e1', 'user-1')).resolves.toMatchObject({ id: 'reg-confirmed' });
    expect(notifyEventCancellation).toHaveBeenCalledWith('reg-confirmed');
  });
});

describe('EventService.cancelRegistration — remboursement', () => {
  beforeEach(() => { jest.clearAllMocks(); });
  afterEach(() => { jest.restoreAllMocks(); });

  it('inscription PAID annulée avant clôture → RefundService.refund appelé + REFUNDED', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue({ registrationDeadline: FUTURE, clubId: 'club-demo', requirePrepayment: true } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.eventRegistration.findFirst.mockResolvedValue({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'PAID' } as any);
    prismaMock.eventRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED' } as any);
    prismaMock.payment.findFirst.mockResolvedValue({ id: 'pay1', amount: 15 } as any);
    const refundSpy = jest.spyOn(RefundService.prototype, 'refund').mockResolvedValue({ id: 'rf1' } as any);

    await new EventService().cancelRegistration('e1', 'user-1');

    expect(refundSpy).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'pay1', clubId: 'club-demo', amount: 15 }));
    expect(prismaMock.eventRegistration.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'r1' }, data: { paymentStatus: 'REFUNDED' } }));
  });

  it('inscription NONE (gratuite) → pas de remboursement', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue({ registrationDeadline: FUTURE, clubId: 'club-demo', requirePrepayment: false } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.eventRegistration.findFirst.mockResolvedValue({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'NONE' } as any);
    prismaMock.eventRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED' } as any);
    const refundSpy = jest.spyOn(RefundService.prototype, 'refund');
    await new EventService().cancelRegistration('e1', 'user-1');
    expect(refundSpy).not.toHaveBeenCalled();
  });
});

describe('EventService.adminRemoveRegistration — remboursement', () => {
  beforeEach(() => { jest.clearAllMocks(); });
  afterEach(() => { jest.restoreAllMocks(); });

  it('retrait admin d une inscription PAID → RefundService.refund appelé (motif club) + REFUNDED', async () => {
    prismaMock.eventRegistration.findFirst
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED' } as any) // findClubRegistration
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'PAID' } as any); // dans la tx
    prismaMock.clubEvent.findUnique.mockResolvedValue({ requirePrepayment: true } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.eventRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED' } as any);
    // 3e appel findFirst (recherche de promotion dans cancelAndPromoteTx) → undefined = pas de promu.
    prismaMock.payment.findFirst.mockResolvedValue({ id: 'pay1', amount: 8 } as any);
    const refundSpy = jest.spyOn(RefundService.prototype, 'refund').mockResolvedValue({ id: 'rf1' } as any);

    await new EventService().adminRemoveRegistration('e1', 'r1', 'club-demo');

    expect(refundSpy).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'pay1', clubId: 'club-demo', amount: 8, reason: 'Retrait par le club' }));
  });

  it('retrait admin d une inscription non payée → pas de remboursement', async () => {
    prismaMock.eventRegistration.findFirst
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED' } as any)
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'NONE' } as any);
    prismaMock.clubEvent.findUnique.mockResolvedValue({ requirePrepayment: false } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.eventRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED' } as any);
    const refundSpy = jest.spyOn(RefundService.prototype, 'refund');

    await new EventService().adminRemoveRegistration('e1', 'r1', 'club-demo');

    expect(refundSpy).not.toHaveBeenCalled();
  });
});

describe('EventService.updateEvent — remboursement à l annulation', () => {
  beforeEach(() => { jest.clearAllMocks(); });
  afterEach(() => { jest.restoreAllMocks(); });

  it('annulation de l event par le club → rembourse chaque inscription PAID (motif club)', async () => {
    prismaMock.clubEvent.findFirst.mockResolvedValue({ id: 'e1', status: 'PUBLISHED', price: 8, requirePrepayment: true } as any);
    prismaMock.clubEvent.update.mockResolvedValue({ id: 'e1', status: 'CANCELLED' } as any);
    prismaMock.eventRegistration.findMany.mockResolvedValue([{ id: 'r1' }, { id: 'r2' }] as any);
    prismaMock.payment.findFirst
      .mockResolvedValueOnce({ id: 'pay1', amount: 8 } as any)
      .mockResolvedValueOnce({ id: 'pay2', amount: 8 } as any);
    prismaMock.eventRegistration.update.mockResolvedValue({} as any);
    const refundSpy = jest.spyOn(RefundService.prototype, 'refund').mockResolvedValue({ id: 'rf' } as any);

    await new EventService().updateEvent('e1', 'club-demo', { status: 'CANCELLED' });

    expect(refundSpy).toHaveBeenCalledTimes(2);
    expect(refundSpy).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'pay1', clubId: 'club-demo', amount: 8, reason: 'Annulation par le club' }));
    expect(refundSpy).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'pay2', amount: 8, reason: 'Annulation par le club' }));
  });

  it('mise à jour SANS transition vers CANCELLED → aucun remboursement', async () => {
    prismaMock.clubEvent.findFirst.mockResolvedValue({ id: 'e1', status: 'PUBLISHED', price: 8, requirePrepayment: false } as any);
    prismaMock.clubEvent.update.mockResolvedValue({ id: 'e1', status: 'PUBLISHED' } as any);
    const refundSpy = jest.spyOn(RefundService.prototype, 'refund');

    await new EventService().updateEvent('e1', 'club-demo', { name: 'Nouveau nom' });

    expect(refundSpy).not.toHaveBeenCalled();
  });
});

describe('EventService.adminCreateSeries', () => {
  let service: EventService;
  beforeEach(() => {
    service = new EventService();
    prismaMock.club.findUnique.mockResolvedValue({ timezone: 'Europe/Paris' } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    (prismaMock.clubEventSeries.create as any).mockImplementation(async ({ data }: any) => ({ id: 'series-1', ...data }));
    let n = 0;
    (prismaMock.clubEvent.create as any).mockImplementation(async ({ data }: any) => ({ id: `ev-${++n}`, ...data }));
  });

  const seriesInput = {
    name: 'Mêlée du jeudi', kind: 'MELEE' as const, description: null,
    capacity: 12, price: 5, memberOnly: true, requirePrepayment: false, clubSportId: null,
    weekday: 4, startLocal: '18:00', durationMin: 90, deadlineLeadMinutes: 240,
    startDate: '2026-08-06', endDate: '2026-08-27', status: 'PUBLISHED' as const,
  };

  it('crée la série et une occurrence par jeudi entre startDate et endDate', async () => {
    const result = await service.adminCreateSeries('club-demo', seriesInput);
    expect(result.seriesId).toBe('series-1');
    expect(result.created).toBe(4); // 4 jeudis (06,13,20,27 août 2026)
    expect(prismaMock.clubEvent.create).toHaveBeenCalledTimes(4);
  });

  it('calcule registrationDeadline = début − deadlineLeadMinutes pour chaque occurrence', async () => {
    await service.adminCreateSeries('club-demo', seriesInput);
    const firstCall = (prismaMock.clubEvent.create as jest.Mock).mock.calls[0][0];
    const start = firstCall.data.startTime as Date;
    const deadline = firstCall.data.registrationDeadline as Date;
    expect(deadline.getTime()).toBe(start.getTime() - 240 * 60000);
  });

  it('applique le même statut (DRAFT/PUBLISHED) à toutes les occurrences', async () => {
    await service.adminCreateSeries('club-demo', { ...seriesInput, status: 'DRAFT' });
    const calls = (prismaMock.clubEvent.create as jest.Mock).mock.calls;
    for (const c of calls) expect(c[0].data.status).toBe('DRAFT');
  });

  it('rejette une série de plus de 60 occurrences (SERIES_TOO_LONG)', async () => {
    await expect(service.adminCreateSeries('club-demo', {
      ...seriesInput, startDate: '2026-01-01', endDate: '2028-01-01',
    })).rejects.toThrow('SERIES_TOO_LONG');
  });

  it('rejette un clubSportId qui n\'appartient pas au club (VALIDATION_ERROR)', async () => {
    prismaMock.clubSport.findFirst.mockResolvedValue(null);
    await expect(service.adminCreateSeries('club-demo', { ...seriesInput, clubSportId: 'cs-other' }))
      .rejects.toThrow('VALIDATION_ERROR');
  });

  it('persiste excludedDates sur la série et ne crée pas d\'occurrence pour une date exclue', async () => {
    // 4 jeudis (06,13,20,27 août) — on exclut le 13.
    const result = await service.adminCreateSeries('club-demo', {
      ...seriesInput, excludedPeriods: [{ start: '2026-08-13', end: '2026-08-13' }],
    });
    expect(result.created).toBe(3);
    expect(result.excluded).toBe(1);
    expect(prismaMock.clubEventSeries.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ excludedDates: [{ start: '2026-08-13', end: '2026-08-13' }] }),
    }));
    const starts = (prismaMock.clubEvent.create as jest.Mock).mock.calls.map((c) => (c[0].data.startTime as Date).toISOString());
    expect(starts).not.toContain('2026-08-13T16:00:00.000Z');
  });

  it('sans excludedPeriods, persiste un tableau vide et excluded=0', async () => {
    const result = await service.adminCreateSeries('club-demo', seriesInput);
    expect(result.excluded).toBe(0);
    expect(prismaMock.clubEventSeries.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ excludedDates: [] }),
    }));
  });
});

describe('EventService.adminExtendSeries', () => {
  let service: EventService;
  const series = () => ({
    id: 'series-1', clubId: 'club-demo', name: 'Mêlée du jeudi', kind: 'MELEE', description: null,
    capacity: 12, price: new (require('@prisma/client').Prisma.Decimal)(5), memberOnly: true,
    requirePrepayment: false, clubSportId: null, weekday: 4, startLocal: '18:00', durationMin: 90,
    deadlineLeadMinutes: 240, startDate: new Date('2026-08-06T00:00:00.000Z'),
    endDate: new Date('2026-08-27T00:00:00.000Z'), cancelledAt: null,
  });

  beforeEach(() => {
    service = new EventService();
    prismaMock.club.findUnique.mockResolvedValue({ timezone: 'Europe/Paris' } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    let n = 0;
    (prismaMock.clubEvent.create as any).mockImplementation(async ({ data }: any) => ({ id: `ev-new-${++n}`, ...data }));
  });

  it('SERIES_NOT_FOUND si la série n\'existe pas', async () => {
    prismaMock.clubEventSeries.findUnique.mockResolvedValue(null);
    await expect(service.adminExtendSeries('missing', 'club-demo', '2026-09-24'))
      .rejects.toThrow('SERIES_NOT_FOUND');
  });

  it('CLUB_MISMATCH si la série appartient à un autre club', async () => {
    prismaMock.clubEventSeries.findUnique.mockResolvedValue({ ...series(), clubId: 'other-club' } as any);
    await expect(service.adminExtendSeries('series-1', 'club-demo', '2026-09-24'))
      .rejects.toThrow('CLUB_MISMATCH');
  });

  it('SERIES_CANCELLED si la série est déjà annulée', async () => {
    prismaMock.clubEventSeries.findUnique.mockResolvedValue({ ...series(), cancelledAt: new Date() } as any);
    await expect(service.adminExtendSeries('series-1', 'club-demo', '2026-09-24'))
      .rejects.toThrow('SERIES_CANCELLED');
  });

  it('ne crée que le delta (occurrences après la dernière existante), met à jour endDate', async () => {
    prismaMock.clubEventSeries.findUnique.mockResolvedValue(series() as any);
    prismaMock.clubEvent.findFirst.mockResolvedValue({ startTime: new Date('2026-08-27T16:00:00.000Z') } as any);
    prismaMock.clubEventSeries.update.mockResolvedValue({} as any);
    prismaMock.clubEvent.count.mockResolvedValue(4 as any); // 4 occurrences existantes

    const result = await service.adminExtendSeries('series-1', 'club-demo', '2026-09-10');

    // Prolongation du 27 août au 10 sept 2026 → jeudis 03 et 10 sept = 2 nouvelles occurrences.
    expect(result.created).toBe(2);
    expect(prismaMock.clubEventSeries.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'series-1' },
      data: expect.objectContaining({ endDate: new Date('2026-09-10T00:00:00.000Z') }),
    }));
  });

  it('refuse si le total (existantes + delta) dépasserait 60 (SERIES_TOO_LONG)', async () => {
    prismaMock.clubEventSeries.findUnique.mockResolvedValue(series() as any);
    prismaMock.clubEvent.findFirst.mockResolvedValue({ startTime: new Date('2026-08-27T16:00:00.000Z') } as any);
    prismaMock.clubEvent.count.mockResolvedValue(59 as any); // 59 existantes + 2 nouvelles > 60
    await expect(service.adminExtendSeries('series-1', 'club-demo', '2026-09-10'))
      .rejects.toThrow('SERIES_TOO_LONG');
  });

  it('réapplique excludedDates déjà stockées sur la fenêtre prolongée', async () => {
    // Prolongation du 27 août au 10 sept 2026 → jeudis 03 et 10 sept normalement ; on exclut le 03.
    prismaMock.clubEventSeries.findUnique.mockResolvedValue({
      ...series(), excludedDates: [{ start: '2026-09-03', end: '2026-09-03' }],
    } as any);
    prismaMock.clubEvent.findFirst.mockResolvedValue({ startTime: new Date('2026-08-27T16:00:00.000Z') } as any);
    prismaMock.clubEventSeries.update.mockResolvedValue({} as any);
    prismaMock.clubEvent.count.mockResolvedValue(4 as any);

    const result = await service.adminExtendSeries('series-1', 'club-demo', '2026-09-10');

    expect(result.created).toBe(1); // seul le 10 sept est créé
    expect(result.excluded).toBe(1);
  });

  it('ne recompte pas dans excluded une exclusion antérieure à la dernière occurrence existante', async () => {
    // La série a deux exclusions stockées : une ANCIENNE (avant la dernière occurrence
    // existante du 27 août), une NOUVELLE (dans la fenêtre prolongée). Seule la nouvelle
    // doit compter dans `excluded` — l'ancienne a déjà été prise en compte à la création.
    prismaMock.clubEventSeries.findUnique.mockResolvedValue({
      ...series(), excludedDates: [
        { start: '2026-08-13', end: '2026-08-13' }, // ancienne, avant le 27 août
        { start: '2026-09-03', end: '2026-09-03' }, // nouvelle, dans la fenêtre prolongée
      ],
    } as any);
    prismaMock.clubEvent.findFirst.mockResolvedValue({ startTime: new Date('2026-08-27T16:00:00.000Z') } as any);
    prismaMock.clubEventSeries.update.mockResolvedValue({} as any);
    prismaMock.clubEvent.count.mockResolvedValue(4 as any);

    const result = await service.adminExtendSeries('series-1', 'club-demo', '2026-09-10');

    expect(result.created).toBe(1); // seul le 10 sept est créé (le 03 sept reste exclu)
    expect(result.excluded).toBe(1); // seule la nouvelle exclusion (03 sept) compte, pas celle du 13 août
  });
});

describe('EventService.adminCancelSeries', () => {
  let service: EventService;
  beforeEach(() => { service = new EventService(); });

  it('SERIES_NOT_FOUND si la série n\'existe pas', async () => {
    prismaMock.clubEventSeries.findUnique.mockResolvedValue(null);
    await expect(service.adminCancelSeries('missing', 'club-demo')).rejects.toThrow('SERIES_NOT_FOUND');
  });

  it('CLUB_MISMATCH si la série appartient à un autre club', async () => {
    prismaMock.clubEventSeries.findUnique.mockResolvedValue({ id: 'series-1', clubId: 'other' } as any);
    await expect(service.adminCancelSeries('series-1', 'club-demo')).rejects.toThrow('CLUB_MISMATCH');
  });

  it('annule chaque occurrence future non annulée via updateEvent (notif + remboursement réutilisés), laisse les passées intactes', async () => {
    prismaMock.clubEventSeries.findUnique.mockResolvedValue({ id: 'series-1', clubId: 'club-demo' } as any);
    prismaMock.clubEvent.findMany.mockResolvedValue([{ id: 'ev-future-1' }, { id: 'ev-future-2' }] as any);
    const updateSpy = jest.spyOn(service, 'updateEvent').mockResolvedValue({} as any);
    prismaMock.clubEventSeries.update.mockResolvedValue({} as any);

    const result = await service.adminCancelSeries('series-1', 'club-demo');

    expect(result.cancelled).toBe(2);
    expect(updateSpy).toHaveBeenCalledWith('ev-future-1', 'club-demo', { status: 'CANCELLED' });
    expect(updateSpy).toHaveBeenCalledWith('ev-future-2', 'club-demo', { status: 'CANCELLED' });
    // La requête ne cible que les occurrences futures non déjà annulées.
    expect(prismaMock.clubEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ seriesId: 'series-1', status: { not: 'CANCELLED' }, startTime: { gt: expect.any(Date) } }),
    }));
    expect(prismaMock.clubEventSeries.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'series-1' }, data: expect.objectContaining({ cancelledAt: expect.any(Date) }),
    }));
    updateSpy.mockRestore();
  });

  it('idempotent : renvoie {cancelled:0} sans erreur si aucune occurrence future ne reste (série déjà annulée)', async () => {
    prismaMock.clubEventSeries.findUnique.mockResolvedValue({ id: 'series-1', clubId: 'club-demo' } as any);
    prismaMock.clubEvent.findMany.mockResolvedValue([]);
    prismaMock.clubEventSeries.update.mockResolvedValue({} as any);

    const result = await service.adminCancelSeries('series-1', 'club-demo');
    expect(result.cancelled).toBe(0);
  });
});

describe('EventService.adminAddExclusionPeriod', () => {
  let service: EventService;
  beforeEach(() => {
    service = new EventService();
    prismaMock.club.findUnique.mockResolvedValue({ timezone: 'Europe/Paris' } as any);
  });

  it('SERIES_NOT_FOUND si la série n\'existe pas', async () => {
    prismaMock.clubEventSeries.findUnique.mockResolvedValue(null);
    await expect(service.adminAddExclusionPeriod('missing', 'club-demo', { start: '2026-12-20', end: '2027-01-05' }))
      .rejects.toThrow('SERIES_NOT_FOUND');
  });

  it('CLUB_MISMATCH si la série appartient à un autre club', async () => {
    prismaMock.clubEventSeries.findUnique.mockResolvedValue({ id: 'series-1', clubId: 'other', excludedDates: [] } as any);
    await expect(service.adminAddExclusionPeriod('series-1', 'club-demo', { start: '2026-12-20', end: '2027-01-05' }))
      .rejects.toThrow('CLUB_MISMATCH');
  });

  it('VALIDATION_ERROR si end < start', async () => {
    prismaMock.clubEventSeries.findUnique.mockResolvedValue({ id: 'series-1', clubId: 'club-demo', excludedDates: [] } as any);
    await expect(service.adminAddExclusionPeriod('series-1', 'club-demo', { start: '2027-01-05', end: '2026-12-20' }))
      .rejects.toThrow('VALIDATION_ERROR');
  });

  it('ajoute la période aux excludedDates existantes et annule uniquement les occurrences futures dans la fenêtre', async () => {
    prismaMock.clubEventSeries.findUnique.mockResolvedValue({
      id: 'series-1', clubId: 'club-demo', excludedDates: [{ start: '2026-08-13', end: '2026-08-13' }],
    } as any);
    prismaMock.clubEventSeries.update.mockResolvedValue({} as any);
    prismaMock.clubEvent.findMany.mockResolvedValue([{ id: 'ev-in-window' }] as any);
    const updateSpy = jest.spyOn(service, 'updateEvent').mockResolvedValue({} as any);

    const result = await service.adminAddExclusionPeriod('series-1', 'club-demo', { start: '2026-12-20', end: '2027-01-05' });

    expect(result.cancelled).toBe(1);
    expect(updateSpy).toHaveBeenCalledWith('ev-in-window', 'club-demo', { status: 'CANCELLED' });
    expect(prismaMock.clubEventSeries.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'series-1' },
      data: { excludedDates: [{ start: '2026-08-13', end: '2026-08-13' }, { start: '2026-12-20', end: '2027-01-05' }] },
    }));
    expect(prismaMock.clubEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        seriesId: 'series-1',
        status: { not: 'CANCELLED' },
        startTime: expect.objectContaining({ gt: expect.any(Date), gte: expect.any(Date), lte: expect.any(Date) }),
      }),
    }));
    updateSpy.mockRestore();
  });

  it('ne touche à rien si aucune occurrence future ne tombe dans la période (cancelled: 0)', async () => {
    prismaMock.clubEventSeries.findUnique.mockResolvedValue({ id: 'series-1', clubId: 'club-demo', excludedDates: [] } as any);
    prismaMock.clubEventSeries.update.mockResolvedValue({} as any);
    prismaMock.clubEvent.findMany.mockResolvedValue([]);

    const result = await service.adminAddExclusionPeriod('series-1', 'club-demo', { start: '2026-12-20', end: '2027-01-05' });
    expect(result.cancelled).toBe(0);
  });

  it('ne réécrit pas excludedDates si la période est déjà stockée (dédup), mais relance quand même le scan d\'annulation', async () => {
    prismaMock.clubEventSeries.findUnique.mockResolvedValue({
      id: 'series-1', clubId: 'club-demo', excludedDates: [{ start: '2026-12-20', end: '2027-01-05' }],
    } as any);
    prismaMock.clubEvent.findMany.mockResolvedValue([{ id: 'ev-in-window' }] as any);
    const updateSpy = jest.spyOn(service, 'updateEvent').mockResolvedValue({} as any);

    const result = await service.adminAddExclusionPeriod('series-1', 'club-demo', { start: '2026-12-20', end: '2027-01-05' });

    expect(prismaMock.clubEventSeries.update).not.toHaveBeenCalled();
    expect(result.cancelled).toBe(1);
    expect(updateSpy).toHaveBeenCalledWith('ev-in-window', 'club-demo', { status: 'CANCELLED' });
    updateSpy.mockRestore();
  });

  it('SERIES_CANCELLED si la série est déjà annulée', async () => {
    prismaMock.clubEventSeries.findUnique.mockResolvedValue({
      id: 'series-1', clubId: 'club-demo', excludedDates: [], cancelledAt: new Date(),
    } as any);
    await expect(service.adminAddExclusionPeriod('series-1', 'club-demo', { start: '2026-12-20', end: '2027-01-05' }))
      .rejects.toThrow('SERIES_CANCELLED');
  });
});

describe('EventService.adminGetSeriesDetail', () => {
  let service: EventService;
  beforeEach(() => { service = new EventService(); });

  it('renvoie les périodes déjà exclues', async () => {
    prismaMock.clubEventSeries.findUnique.mockResolvedValue({
      clubId: 'club-demo', excludedDates: [{ start: '2026-12-20', end: '2027-01-05' }],
    } as any);
    const result = await service.adminGetSeriesDetail('series-1', 'club-demo');
    expect(result).toEqual({ excludedDates: [{ start: '2026-12-20', end: '2027-01-05' }] });
  });

  it('renvoie un tableau vide si excludedDates est absent', async () => {
    prismaMock.clubEventSeries.findUnique.mockResolvedValue({ clubId: 'club-demo', excludedDates: null } as any);
    const result = await service.adminGetSeriesDetail('series-1', 'club-demo');
    expect(result).toEqual({ excludedDates: [] });
  });

  it('SERIES_NOT_FOUND / CLUB_MISMATCH', async () => {
    prismaMock.clubEventSeries.findUnique.mockResolvedValue(null);
    await expect(service.adminGetSeriesDetail('missing', 'club-demo')).rejects.toThrow('SERIES_NOT_FOUND');
    prismaMock.clubEventSeries.findUnique.mockResolvedValue({ clubId: 'other', excludedDates: [] } as any);
    await expect(service.adminGetSeriesDetail('series-1', 'club-demo')).rejects.toThrow('CLUB_MISMATCH');
  });
});

// Task 8 groupe-chat-post-clôture : synchronisation best-effort du groupe de chat de l'event
// sur les 5 points d'intégration (promotion/retrait/annulation), miroir single-userId de
// tournament.service.ts (Task 7, cf. commits cf7db454/45a564d9). Chaque test reprend le
// montage prisma d'un test frère déjà prouvé correct pour cette méthode (cf. describes
// ci-dessus) et ajoute uniquement l'assertion groupChatService.
describe('event.service — synchronisation groupe de chat', () => {
  beforeEach(() => { jest.clearAllMocks(); });

  it('adminPromoteRegistration (gratuit) appelle syncPromotion avec le joueur promu', async () => {
    prismaMock.eventRegistration.findFirst.mockResolvedValue({ id: 'r1', status: 'WAITLISTED' } as any); // findClubRegistration
    prismaMock.clubEvent.findUnique.mockResolvedValue({ requirePrepayment: false } as any);
    prismaMock.eventRegistration.update.mockResolvedValue({ id: 'r1', status: 'CONFIRMED', userId: 'user-9' } as any);

    await new EventService().adminPromoteRegistration('e1', 'r1', 'club-demo');

    expect(groupChatService.syncPromotion).toHaveBeenCalledWith('event', 'e1', 'user-9');
  });

  it('adminRemoveRegistration appelle syncRemoval avec le joueur retiré', async () => {
    prismaMock.eventRegistration.findFirst
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED' } as any) // findClubRegistration
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'NONE' } as any) // dans la tx
      .mockResolvedValueOnce(null as any); // pas de WAITLISTED
    prismaMock.clubEvent.findUnique.mockResolvedValue({ requirePrepayment: false } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.eventRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED', userId: 'user-1' } as any);

    await new EventService().adminRemoveRegistration('e1', 'r1', 'club-demo');

    expect(groupChatService.syncRemoval).toHaveBeenCalledWith('event', 'e1', 'user-1');
  });

  it('updateEvent(status: CANCELLED) appelle syncCancellation', async () => {
    prismaMock.clubEvent.findFirst.mockResolvedValue({ id: 'e1', status: 'PUBLISHED', price: 8, requirePrepayment: false } as any);
    prismaMock.clubEvent.update.mockResolvedValue({ id: 'e1', status: 'CANCELLED' } as any);
    prismaMock.eventRegistration.findMany.mockResolvedValue([] as any); // refundAllPaidRegistrations : rien à rembourser

    await new EventService().updateEvent('e1', 'club-demo', { status: 'CANCELLED' } as never);

    expect(groupChatService.syncCancellation).toHaveBeenCalledWith('event', 'e1');
  });

  it('adminRemoveRegistration (gratuit) : si quelqu’un est auto-promu, notifyCancellation appelle aussi syncPromotion pour lui', async () => {
    prismaMock.eventRegistration.findFirst
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED' } as any) // findClubRegistration
      .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'NONE' } as any) // dans la tx
      .mockResolvedValueOnce({ id: 'r2' } as any); // 1er en attente -> promu
    prismaMock.clubEvent.findUnique.mockResolvedValue({ requirePrepayment: false } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.eventRegistration.update
      .mockResolvedValueOnce({ id: 'r1', status: 'CANCELLED', userId: 'user-1' } as any) // annulation de r1
      .mockResolvedValueOnce({ id: 'r2', status: 'CONFIRMED' } as any); // promotion de r2 dans la tx
    // Event gratuit (requirePrepayment: false) → passe par notifyCancellation, qui relit r2
    // (même prismaMock ici, hors tx) pour son eventId/userId avant de synchroniser le chat.
    prismaMock.eventRegistration.findUnique.mockResolvedValue({ eventId: 'e1', userId: 'user-2' } as any);

    await new EventService().adminRemoveRegistration('e1', 'r1', 'club-demo');

    expect(groupChatService.syncPromotion).toHaveBeenCalledWith('event', 'e1', 'user-2');
  });

  it('chargePromotedRegistration (paiement réussi) appelle syncPromotion pour le joueur chargé', async () => {
    const reg = { id: 'r1', status: 'CONFIRMED', paymentStatus: 'DUE', userId: 'user-1', eventId: 'e1', event: { clubId: 'club-demo', price: 15 } };
    prismaMock.eventRegistration.findUnique.mockResolvedValue(reg as any);
    jest.spyOn(StripeService.prototype, 'chargeRegistrationOffSession').mockResolvedValue('pi_ok');
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.eventRegistration.updateMany.mockResolvedValue({ count: 1 } as any);
    jest.spyOn(PackageService, 'nextReceiptNo').mockResolvedValue(1 as any);

    await new EventService().chargePromotedRegistration('r1');

    expect(groupChatService.syncPromotion).toHaveBeenCalledWith('event', 'e1', 'user-1');
  });

  // Bug corrigé côté tournoi (revue de code Task 7) : la synchro du groupe de chat DOIT suivre
  // la promotion réellement confirmée par la cascade de refus de carte, pas l'id pré-charge.
  // r1 (décliné, annulé) et r2 (débité avec succès) ont des userId DISTINCTS pour détecter
  // une confusion. Miroir exact du test tournament.service.test.ts pour ce même scénario.
  it('chargePromotedRegistration : carte refusée → cascade, syncPromotion cible le gagnant réel (r2), jamais r1', async () => {
    const reg = (over: Record<string, unknown> = {}) => ({
      id: 'r1', status: 'CONFIRMED', paymentStatus: 'DUE', userId: 'user-1',
      eventId: 'e1', event: { clubId: 'club-demo', price: 15 }, ...over,
    });
    prismaMock.eventRegistration.findUnique
      .mockResolvedValueOnce(reg({ userId: 'user-1' }) as any)            // 1er appel : reg à débiter (r1, décliné)
      .mockResolvedValueOnce(reg({ id: 'r2', userId: 'user-2' }) as any); // récursion sur le suivant promu (r2, débité avec succès)
    jest.spyOn(StripeService.prototype, 'chargeRegistrationOffSession')
      .mockRejectedValueOnce(new Error('CARD_DECLINED'))
      .mockResolvedValueOnce('pi_ok');
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.$queryRaw.mockResolvedValue([] as any);
    prismaMock.eventRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED' } as any);
    prismaMock.eventRegistration.findFirst.mockResolvedValue({ id: 'r2' } as any); // suivant WAITLISTED
    prismaMock.eventRegistration.updateMany.mockResolvedValue({ count: 1 } as any);
    jest.spyOn(PackageService, 'nextReceiptNo').mockResolvedValue(1 as any);

    await new EventService().chargePromotedRegistration('r1');

    expect(groupChatService.syncPromotion).toHaveBeenCalledTimes(1);
    expect(groupChatService.syncPromotion).toHaveBeenCalledWith('event', 'e1', 'user-2');
    expect(groupChatService.syncPromotion).not.toHaveBeenCalledWith('event', 'e1', 'user-1');
  });

  // Revue holistique post-Task 18 (gap 1, 2e moitié), miroir event du test tournament : une DUE
  // incluse au groupe à la clôture (encore dans son délai) qui expire ensuite doit en sortir —
  // sinon fuite « membre fantôme ». releaseExpiredRegistration n'était testé nulle part pour son
  // chemin complet (seuls les retours anticipés vivent dans jobs/__tests__/cleanup.job.test.ts).
  describe('releaseExpiredRegistration — synchro groupe de chat (gap 1)', () => {
    it('sans promotion (liste d’attente vide) : notifyCancellation appelle syncRemoval pour l’inscrit expiré', async () => {
      prismaMock.eventRegistration.findUnique
        .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'DUE', eventId: 'e1', event: { requirePrepayment: true } } as any) // fetch initial
        .mockResolvedValueOnce({ eventId: 'e1', userId: 'user-1' } as any); // re-fetch dans notifyCancellation
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.$queryRaw.mockResolvedValue([] as any);
      prismaMock.eventRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED', userId: 'user-1' } as any);
      prismaMock.eventRegistration.findFirst.mockResolvedValue(null as any); // pas de WAITLISTED

      await new EventService().releaseExpiredRegistration('r1');

      expect(groupChatService.syncRemoval).toHaveBeenCalledWith('event', 'e1', 'user-1');
    });

    // Scénario réel du gap : event payant + liste d'attente → ce chemin court-circuite
    // notifyCancellation (pour ne pas doubler la notif de promotion), donc syncRemoval pour
    // l'expiré doit être appelé explicitement à cet endroit précis (pas via notifyCancellation).
    it('avec promotion (event payant) : appelle quand même syncRemoval pour l’inscrit expiré', async () => {
      prismaMock.eventRegistration.findUnique
        .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'DUE', eventId: 'e1', event: { requirePrepayment: true } } as any);
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.$queryRaw.mockResolvedValue([] as any);
      prismaMock.eventRegistration.update.mockResolvedValueOnce({ id: 'r1', status: 'CANCELLED', userId: 'user-1' } as any);
      prismaMock.eventRegistration.findFirst.mockResolvedValue({ id: 'r2' } as any); // 1er WAITLISTED promu

      await new EventService().releaseExpiredRegistration('r1');

      expect(groupChatService.syncRemoval).toHaveBeenCalledWith('event', 'e1', 'user-1');
    });

    it('un rejet de syncRemoval ne fait pas échouer la libération (best-effort)', async () => {
      prismaMock.eventRegistration.findUnique
        .mockResolvedValueOnce({ id: 'r1', status: 'CONFIRMED', paymentStatus: 'DUE', eventId: 'e1', event: { requirePrepayment: true } } as any)
        .mockResolvedValueOnce({ eventId: 'e1', userId: 'user-1' } as any);
      prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
      prismaMock.$queryRaw.mockResolvedValue([] as any);
      prismaMock.eventRegistration.update.mockResolvedValue({ id: 'r1', status: 'CANCELLED', userId: 'user-1' } as any);
      prismaMock.eventRegistration.findFirst.mockResolvedValue(null as any);
      (groupChatService.syncRemoval as jest.Mock).mockRejectedValueOnce(new Error('boom'));

      await expect(new EventService().releaseExpiredRegistration('r1')).resolves.toBeUndefined();
    });
  });
});

describe('EventService.resolveOrganizer', () => {
  it('accepte un membre ACTIVE portant la facette', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isOrganizer: true } as any);
    await expect(new EventService().resolveOrganizer('club-demo', 'u1')).resolves.toBe(true);
  });

  it('refuse une facette décochée', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isOrganizer: false } as any);
    await expect(new EventService().resolveOrganizer('club-demo', 'u1')).resolves.toBe(false);
  });

  it('refuse une adhésion non ACTIVE', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'BLOCKED', isOrganizer: true } as any);
    await expect(new EventService().resolveOrganizer('club-demo', 'u1')).resolves.toBe(false);
  });

  it('refuse un non-membre', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue(null as any);
    await expect(new EventService().resolveOrganizer('club-demo', 'u1')).resolves.toBe(false);
  });
});

describe('EventService.createEvent — garde de désignation', () => {
  it('refuse un organizerUserId sans la facette', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isOrganizer: false } as any);
    const service = new EventService();
    await expect(service.createEvent('club-demo', {
      name: 'Mêlée du jeudi', kind: 'MELEE',
      startTime: FUTURE, registrationDeadline: FUTURE,
      organizerUserId: 'intrus',
    } as any)).rejects.toThrow('ORGANIZER_INVALID');
    expect(prismaMock.clubEvent.create).not.toHaveBeenCalled();
  });
});

describe('EventService.updateEvent — garde de désignation', () => {
  beforeEach(() => { jest.clearAllMocks(); });

  it('refuse un organizerUserId sans la facette', async () => {
    prismaMock.clubEvent.findFirst.mockResolvedValue({ id: 'e1', status: 'PUBLISHED', price: null, requirePrepayment: false } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isOrganizer: false } as any);
    const service = new EventService();
    await expect(service.updateEvent('e1', 'club-demo', {
      organizerUserId: 'intrus',
    } as any)).rejects.toThrow('ORGANIZER_INVALID');
    expect(prismaMock.clubEvent.update).not.toHaveBeenCalled();
  });

  // L'organisateur GARDE sa mission quand la facette lui est retirée (règle du domaine, miroir
  // du J/A) — et le formulaire de /admin/events renvoie TOUJOURS organizerUserId. Valider à
  // chaque PATCH rendait donc l'event définitivement inéditable dès son organisateur déchu :
  // changer la seule capacité échouait en ORGANIZER_INVALID. La garde ne porte que sur un
  // CHANGEMENT de désignation.
  it('garder l organisateur inchangé passe, même déchu de la facette', async () => {
    prismaMock.clubEvent.findFirst.mockResolvedValue({ id: 'e1', status: 'PUBLISHED', price: null, requirePrepayment: false, organizerUserId: 'dechu' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isOrganizer: false } as any);
    prismaMock.clubEvent.update.mockResolvedValue({ id: 'e1' } as any);

    await expect(new EventService().updateEvent('e1', 'club-demo', {
      capacity: 16, organizerUserId: 'dechu',
    } as any)).resolves.toBeDefined();
    expect(prismaMock.clubEvent.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ organizerUserId: 'dechu' }) }),
    );
  });

  it('désigner un NOUVEL organisateur sans la facette reste refusé, même si l ancien était déchu', async () => {
    prismaMock.clubEvent.findFirst.mockResolvedValue({ id: 'e1', status: 'PUBLISHED', price: null, requirePrepayment: false, organizerUserId: 'dechu' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isOrganizer: false } as any);

    await expect(new EventService().updateEvent('e1', 'club-demo', {
      organizerUserId: 'intrus',
    } as any)).rejects.toThrow('ORGANIZER_INVALID');
    expect(prismaMock.clubEvent.update).not.toHaveBeenCalled();
  });

  // Désignation TARDIVE : le groupe de chat est créé à la clôture des inscriptions. Sans cette
  // synchro, un organisateur nommé après coup resterait dehors — bloquant, il est le seul
  // membre côté club dans le groupe.
  it('changer l organisateur synchronise le groupe (ancien → nouveau)', async () => {
    prismaMock.clubEvent.findFirst.mockResolvedValue({ id: 'e1', status: 'PUBLISHED', price: null, requirePrepayment: false, organizerUserId: 'ancien-orga' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isOrganizer: true } as any);
    prismaMock.clubEvent.update.mockResolvedValue({ id: 'e1' } as any);
    await new EventService().updateEvent('e1', 'club-demo', { organizerUserId: 'nouveau-orga' } as any);
    expect(groupChatService.syncHost).toHaveBeenCalledWith('event', 'e1', 'ancien-orga', 'nouveau-orga');
  });

  it('une mise à jour sans organizerUserId ne touche jamais au groupe', async () => {
    prismaMock.clubEvent.findFirst.mockResolvedValue({ id: 'e1', status: 'PUBLISHED', price: null, requirePrepayment: false, organizerUserId: 'ancien-orga' } as any);
    prismaMock.clubEvent.update.mockResolvedValue({ id: 'e1' } as any);
    await new EventService().updateEvent('e1', 'club-demo', { name: 'Mêlée du jeudi' } as any);
    expect(groupChatService.syncHost).not.toHaveBeenCalled();
  });
});

describe('EventService — organisateur des séries', () => {
  it('adminCreateSeries recopie l’organisateur sur chaque occurrence', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isOrganizer: true } as any);
    prismaMock.club.findUnique.mockResolvedValue({ timezone: 'Europe/Paris' } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.clubEventSeries.create.mockResolvedValue({ id: 's1' } as any);
    prismaMock.clubEvent.create.mockResolvedValue({ id: 'e1' } as any);

    await new EventService().adminCreateSeries('club-demo', {
      name: 'Mêlée du jeudi', kind: 'MELEE', weekday: 4, startLocal: '19:00', durationMin: 90,
      deadlineLeadMinutes: 240, startDate: '2026-08-06', endDate: '2026-08-20', status: 'PUBLISHED',
      organizerUserId: 'u1',
    } as any);

    expect(prismaMock.clubEventSeries.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ organizerUserId: 'u1' }) }),
    );
    for (const call of prismaMock.clubEvent.create.mock.calls) {
      expect((call[0] as any).data.organizerUserId).toBe('u1');
    }
  });

  it('adminCreateSeries refuse un organisateur sans la facette', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isOrganizer: false } as any);
    prismaMock.club.findUnique.mockResolvedValue({ timezone: 'Europe/Paris' } as any);
    await expect(new EventService().adminCreateSeries('club-demo', {
      name: 'Mêlée', kind: 'MELEE', weekday: 4, startLocal: '19:00', durationMin: 90,
      deadlineLeadMinutes: 240, startDate: '2026-08-06', endDate: '2026-08-20', status: 'PUBLISHED',
      organizerUserId: 'intrus',
    } as any)).rejects.toThrow('ORGANIZER_INVALID');
    expect(prismaMock.clubEventSeries.create).not.toHaveBeenCalled();
  });

  it('adminExtendSeries propage l’organisateur de la série aux nouvelles occurrences', async () => {
    prismaMock.clubEventSeries.findUnique.mockResolvedValue({
      id: 's1', clubId: 'club-demo', cancelledAt: null, name: 'Mêlée', kind: 'MELEE', description: null,
      weekday: 4, startLocal: '19:00', durationMin: 90, deadlineLeadMinutes: 240,
      startDate: new Date('2026-08-06T00:00:00.000Z'), capacity: null, price: null, memberOnly: true,
      requirePrepayment: false, clubSportId: null, organizerUserId: 'u1',
    } as any);
    prismaMock.club.findUnique.mockResolvedValue({ timezone: 'Europe/Paris' } as any);
    prismaMock.clubEvent.findFirst.mockResolvedValue(null as any);
    prismaMock.clubEvent.count.mockResolvedValue(0 as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.clubEvent.create.mockResolvedValue({ id: 'e9' } as any);

    await new EventService().adminExtendSeries('s1', 'club-demo', '2026-08-27');

    expect(prismaMock.clubEvent.create).toHaveBeenCalled();
    for (const call of prismaMock.clubEvent.create.mock.calls) {
      expect((call[0] as any).data.organizerUserId).toBe('u1');
    }
  });
});

describe('EventService.assertOrganizerContactable', () => {
  const evt = (o: Record<string, unknown> = {}) => ({
    id: 'e1', status: 'PUBLISHED', clubId: 'club-demo', organizerUserId: 'u1',
    registrationDeadline: new Date(Date.now() - 3_600_000), // clôture passée
    club: { slug: 'padel-arena-paris' }, ...o,
  });

  it('refuse un non-inscrit', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(evt() as any);
    prismaMock.eventRegistration.findFirst.mockResolvedValue(null as any);
    await expect(new EventService().assertOrganizerContactable('e1', 'moi')).rejects.toThrow('NOT_REGISTERED');
  });

  it('refuse un event sans organisateur', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(evt({ organizerUserId: null }) as any);
    prismaMock.eventRegistration.findFirst.mockResolvedValue({ id: 'r1' } as any);
    await expect(new EventService().assertOrganizerContactable('e1', 'moi')).rejects.toThrow('EVENT_NO_ORGANIZER');
  });

  it('refuse quand la politique est fermée', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(evt() as any);
    prismaMock.eventRegistration.findFirst.mockResolvedValue({ id: 'r1' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isOrganizer: true, refereeContactPolicy: 'NEVER' } as any);
    await expect(new EventService().assertOrganizerContactable('e1', 'moi')).rejects.toThrow('ORGANIZER_NOT_CONTACTABLE');
  });

  // Kill-switch : la facette isOrganizer décochée après la désignation doit couper le contact
  // même si organizerUserId reste posé et que la politique personnelle serait ouverte (ALWAYS).
  it('refuse quand la facette isOrganizer a été décochée après la désignation (kill-switch)', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(evt() as any);
    prismaMock.eventRegistration.findFirst.mockResolvedValue({ id: 'r1' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({ status: 'ACTIVE', isOrganizer: false, refereeContactPolicy: 'ALWAYS' } as any);
    await expect(new EventService().assertOrganizerContactable('e1', 'moi')).rejects.toThrow('ORGANIZER_NOT_CONTACTABLE');
  });

  it('renvoie l’identité quand tout est réuni', async () => {
    prismaMock.clubEvent.findUnique.mockResolvedValue(evt() as any);
    prismaMock.eventRegistration.findFirst.mockResolvedValue({ id: 'r1' } as any);
    prismaMock.clubMembership.findUnique.mockResolvedValue({
      status: 'ACTIVE', isOrganizer: true, refereeContactPolicy: 'AFTER_DEADLINE',
      refereeContactMessaging: true, refereeContactPhone: null, refereeContactEmail: null,
    } as any);
    await expect(new EventService().assertOrganizerContactable('e1', 'moi')).resolves.toEqual({
      organizerUserId: 'u1', clubSlug: 'padel-arena-paris',
      channels: { messaging: true, phone: null, email: null },
    });
    // `prismaMock` est un mockDeep : il IGNORE le `select` et rend ce que le mock a posé. Sans
    // cette assertion, en retirer une colonne laisserait la suite verte alors qu'en production
    // le canal vaudrait `undefined` — lecture et porte DM répondraient 409 à tout le monde.
    const arg = (prismaMock.clubMembership.findUnique as jest.Mock).mock.calls[0][0];
    expect(arg.select).toMatchObject({
      refereeContactMessaging: true, refereeContactPhone: true, refereeContactEmail: true,
    });
  });

  describe('getOrganizerContact / assertOrganizerDmAllowed', () => {
    const armChannels = (over: Record<string, unknown>) => {
      prismaMock.clubEvent.findUnique.mockResolvedValue(evt() as any);
      prismaMock.eventRegistration.findFirst.mockResolvedValue({ id: 'r1' } as any);
      prismaMock.clubMembership.findUnique.mockResolvedValue({
        status: 'ACTIVE', isOrganizer: true, refereeContactPolicy: 'ALWAYS',
        refereeContactMessaging: true, refereeContactPhone: null, refereeContactEmail: null, ...over,
      } as any);
    };

    it('rend tous les canaux ouverts par l’organisateur', async () => {
      armChannels({ refereeContactEmail: 'lea@palova.fr' });
      await expect(new EventService().getOrganizerContact('e1', 'moi'))
        .resolves.toEqual({ messaging: true, phone: null, email: 'lea@palova.fr' });
    });

    it('refuse quand aucun canal n’est ouvert', async () => {
      armChannels({ refereeContactMessaging: false });
      await expect(new EventService().getOrganizerContact('e1', 'moi'))
        .rejects.toThrow('ORGANIZER_NOT_CONTACTABLE');
    });

    it('assertOrganizerDmAllowed refuse quand la messagerie est décochée', async () => {
      armChannels({ refereeContactMessaging: false, refereeContactPhone: '06 12 34 56 78' });
      await expect(new EventService().assertOrganizerDmAllowed('e1', 'moi'))
        .rejects.toThrow('ORGANIZER_NOT_CONTACTABLE');
    });

    // Le réglage est le MÊME que celui du J/A : les mêmes colonnes servent les deux facettes.
    it('lit les canaux sur les mêmes colonnes que la facette juge-arbitre', async () => {
      armChannels({ refereeContactPhone: '06 12 34 56 78' });
      await expect(new EventService().getOrganizerContact('e1', 'moi'))
        .resolves.toEqual({ messaging: true, phone: '06 12 34 56 78', email: null });
    });
  });
});

describe('EventService — terrains bloqués', () => {
  beforeEach(() => { releaseCourtBlocksMock.mockReset().mockResolvedValue({ released: 0 }); });

  it('annuler une animation libere ses terrains', async () => {
    prismaMock.clubEvent.findFirst.mockResolvedValue({
      id: 'ev1', status: 'PUBLISHED', price: null, requirePrepayment: false, organizerUserId: null,
    } as any);
    prismaMock.clubEvent.update.mockResolvedValue({ id: 'ev1', status: 'CANCELLED' } as any);
    prismaMock.eventRegistration.findMany.mockResolvedValue([] as any);

    await new EventService().updateEvent('ev1', 'club-demo', { status: 'CANCELLED' } as any);

    expect(releaseCourtBlocksMock).toHaveBeenCalledWith('club-demo', { kind: 'event', id: 'ev1' });
  });

  it('ne libere rien quand l animation etait DEJA annulee', async () => {
    prismaMock.clubEvent.findFirst.mockResolvedValue({
      id: 'ev1', status: 'CANCELLED', price: null, requirePrepayment: false, organizerUserId: null,
    } as any);
    prismaMock.clubEvent.update.mockResolvedValue({ id: 'ev1', status: 'CANCELLED' } as any);

    await new EventService().updateEvent('ev1', 'club-demo', { status: 'CANCELLED' } as any);

    expect(releaseCourtBlocksMock).not.toHaveBeenCalled();
  });

  it('supprimer une animation libere ses terrains AVANT le delete', async () => {
    const order: string[] = [];
    releaseCourtBlocksMock.mockImplementation(async () => { order.push('release'); return { released: 1 }; });
    prismaMock.clubEvent.findFirst.mockResolvedValue({ id: 'ev1' } as any);
    prismaMock.eventRegistration.count.mockResolvedValue(0 as any);
    prismaMock.clubEvent.delete.mockImplementation((async () => { order.push('delete'); return { id: 'ev1' }; }) as any);

    await new EventService().deleteEvent('ev1', 'club-demo');

    expect(order).toEqual(['release', 'delete']);
  });

  it('ne libere rien si la suppression est refusee (des inscrits)', async () => {
    prismaMock.clubEvent.findFirst.mockResolvedValue({ id: 'ev1' } as any);
    prismaMock.eventRegistration.count.mockResolvedValue(2 as any);

    await expect(new EventService().deleteEvent('ev1', 'club-demo')).rejects.toThrow('HAS_REGISTRATIONS');
    expect(releaseCourtBlocksMock).not.toHaveBeenCalled();
  });
});

describe('EventService — cascade series de blocage (lot 2)', () => {
  const SERIES = {
    id: 'evser1', clubId: 'club-demo', name: 'Mêlée', weekday: 2, startLocal: '20:00',
    durationMin: 90, deadlineLeadMinutes: 240, memberOnly: true, requirePrepayment: false,
    capacity: null, price: null, clubSportId: null, organizerUserId: null,
    startDate: new Date('2026-03-03T00:00:00.000Z'), endDate: new Date('2026-03-10T00:00:00.000Z'),
    excludedDates: [], cancelledAt: null,
  };

  beforeEach(() => {
    extendSeriesCourtBlocksMock.mockReset().mockResolvedValue({ extended: [] });
    cancelSeriesCourtBlocksMock.mockReset().mockResolvedValue({ cancelledSeries: 0 });
    excludeSeriesCourtBlocksPeriodMock.mockReset().mockResolvedValue(undefined);
  });

  it('adminExtendSeries prolonge aussi les series de blocage', async () => {
    prismaMock.clubEventSeries.findUnique.mockResolvedValue(SERIES as any);
    prismaMock.club.findUnique.mockResolvedValue({ timezone: 'Europe/Paris' } as any);
    prismaMock.clubEvent.findFirst.mockResolvedValue({ startTime: new Date('2026-03-10T19:00:00Z') } as any);
    prismaMock.clubEvent.count.mockResolvedValue(2 as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    (prismaMock.clubEvent.create as any).mockImplementation(async ({ data }: any) => ({ id: 'ev-new', ...data }));

    await new EventService().adminExtendSeries('evser1', 'club-demo', '2026-03-17');

    expect(extendSeriesCourtBlocksMock).toHaveBeenCalledWith('club-demo', 'evser1', '2026-03-17');
  });

  it('adminCancelSeries cloture aussi les series de blocage', async () => {
    prismaMock.clubEventSeries.findUnique.mockResolvedValue(SERIES as any);
    prismaMock.clubEvent.findMany.mockResolvedValue([] as any);
    prismaMock.clubEventSeries.update.mockResolvedValue({ id: 'evser1' } as any);

    await new EventService().adminCancelSeries('evser1', 'club-demo');

    expect(cancelSeriesCourtBlocksMock).toHaveBeenCalledWith('club-demo', 'evser1');
  });

  it('adminAddExclusionPeriod propage la periode aux series de blocage', async () => {
    prismaMock.clubEventSeries.findUnique.mockResolvedValue(SERIES as any);
    prismaMock.club.findUnique.mockResolvedValue({ timezone: 'Europe/Paris' } as any);
    prismaMock.clubEvent.findMany.mockResolvedValue([] as any);
    prismaMock.clubEventSeries.update.mockResolvedValue({ id: 'evser1' } as any);

    const period = { start: '2026-04-14', end: '2026-04-28' };
    await new EventService().adminAddExclusionPeriod('evser1', 'club-demo', period);

    expect(excludeSeriesCourtBlocksPeriodMock).toHaveBeenCalledWith('club-demo', 'evser1', period);
  });
});
