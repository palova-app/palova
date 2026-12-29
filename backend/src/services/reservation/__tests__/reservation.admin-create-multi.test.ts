import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { ReservationService } from '../reservation.service';

jest.mock('../availabilityCache', () => ({ invalidateClubAvailability: jest.fn() }));
jest.mock('../../infra/sse.service', () => ({
  SSEService: { getInstance: jest.fn(() => ({ broadcast: jest.fn(), broadcastClub: jest.fn() })) },
}));

const base = {
  clubId: 'club-demo', date: '2026-08-22',
  startTime: '17:00', endTime: '18:30', type: 'TOURNAMENT' as const,
};

const resource = (id: string, clubId = 'club-demo') => ({
  id, clubId, club: { timezone: 'Europe/Paris' },
});

/** Une réservation qui OCCUPE le créneau visé, telle que la lit `OCCUPANT_SELECT`. */
const occupant = (over: Record<string, unknown> = {}) => ({
  id: 'busy1', resourceId: 'c2', status: 'CONFIRMED',
  startTime: new Date('2026-08-22T15:00:00Z'), // 17h00 Paris
  endTime: new Date('2026-08-22T16:30:00Z'),
  user: { firstName: 'Marc', lastName: 'Dupont' },
  participants: [],
  payments: [{ amount: 25, refundedAmount: 0 }],
  ...over,
});

function harness(): ReservationService {
  const service = new ReservationService();
  prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
  prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'club-demo', club: { timezone: 'Europe/Paris' } } as any);
  prismaMock.reservation.count.mockResolvedValue(0 as any);
  prismaMock.reservation.findMany.mockResolvedValue([] as any);
  let n = 0;
  (prismaMock.reservation.create as any).mockImplementation(async (a: any) => ({ id: `r${++n}`, ...a.data }));
  jest.spyOn(service as any, 'loadClubReservation').mockImplementation(async (id: unknown) => ({ id }));
  return service;
}

describe('adminCreateReservations — un geste, N terrains', () => {
  let service: ReservationService;
  beforeEach(() => {
    service = harness();
    prismaMock.resource.findMany.mockResolvedValue([resource('c1'), resource('c2'), resource('c3')] as any);
  });

  it('pose le créneau sur chaque terrain coché', async () => {
    const res = await service.adminCreateReservations({ ...base, resourceIds: ['c1', 'c2', 'c3'] });
    expect(res.created).toHaveLength(3);
    expect(res.skipped).toHaveLength(0);
    const posed = (prismaMock.reservation.create as jest.Mock).mock.calls.map((c) => c[0].data.resourceId);
    expect(posed).toEqual(['c1', 'c2', 'c3']);
  });

  it('lit les occupants en UNE requête pour tous les terrains, jamais un compte par terrain', async () => {
    await service.adminCreateReservations({ ...base, resourceIds: ['c1', 'c2', 'c3'] });
    const reads = (prismaMock.reservation.findMany as jest.Mock).mock.calls
      .filter((c) => c[0]?.where?.resourceId?.in);
    expect(reads).toHaveLength(1);
    expect(reads[0][0].where.resourceId.in).toEqual(['c1', 'c2', 'c3']);
  });

  it('succès PARTIEL : pose ce qui est libre et NOMME ce qui est pris', async () => {
    prismaMock.reservation.findMany.mockResolvedValue([occupant()] as any);
    const res = await service.adminCreateReservations({ ...base, resourceIds: ['c1', 'c2', 'c3'] });

    expect(res.created).toHaveLength(2);
    expect(res.skipped).toHaveLength(1);
    expect(res.skipped[0]).toEqual(expect.objectContaining({
      resourceId: 'c2', reservationId: 'busy1', holderName: 'Marc Dupont', paidCents: 2500,
    }));
    const posed = (prismaMock.reservation.create as jest.Mock).mock.calls.map((c) => c[0].data.resourceId);
    expect(posed).toEqual(['c1', 'c3']);
  });

  it('une réservation du club sans joueur est nommée « aucun titulaire », pas « inconnu »', async () => {
    prismaMock.reservation.findMany.mockResolvedValue([occupant({ user: null })] as any);
    const res = await service.adminCreateReservations({ ...base, resourceIds: ['c2'] });
    expect(res.skipped[0].holderName).toBeNull();
    expect(res.created).toHaveLength(0);
  });

  it('le compte rendu suit l ordre des terrains demandés', async () => {
    prismaMock.reservation.findMany.mockResolvedValue([
      occupant({ id: 'b1', resourceId: 'c1' }), occupant({ id: 'b3', resourceId: 'c3' }),
    ] as any);
    const res = await service.adminCreateReservations({ ...base, resourceIds: ['c1', 'c2', 'c3'] });
    expect(res.skipped.map((s) => s.resourceId)).toEqual(['c1', 'c3']);
  });

  it('dédoublonne les terrains : cocher deux fois ne crée pas deux créneaux', async () => {
    const res = await service.adminCreateReservations({ ...base, resourceIds: ['c1', 'c1', 'c2'] });
    expect(res.created).toHaveLength(2);
  });

  it('un seul terrain reste un cas ordinaire', async () => {
    const res = await service.adminCreateReservations({ ...base, resourceIds: ['c1'] });
    expect(res.created).toHaveLength(1);
    expect(res.skipped).toHaveLength(0);
  });
});

describe('adminCreateReservations — ce qu elle refuse', () => {
  let service: ReservationService;
  beforeEach(() => {
    service = harness();
    prismaMock.resource.findMany.mockResolvedValue([resource('c1'), resource('c2')] as any);
  });

  it('aucun terrain : refus franc', async () => {
    await expect(service.adminCreateReservations({ ...base, resourceIds: [] }))
      .rejects.toThrow('VALIDATION_ERROR');
  });

  // ⚠️ Poser quatre joueurs sur six terrains n'a aucun sens. Le refus est EXPLICITE : sans lui,
  // le service poserait le même titulaire sur chaque terrain, en silence.
  it('plusieurs terrains ET un titulaire : refus explicite', async () => {
    await expect(service.adminCreateReservations({ ...base, resourceIds: ['c1', 'c2'], memberUserId: 'u1' }))
      .rejects.toThrow('MULTI_COURT_NO_PLAYERS');
  });

  it('plusieurs terrains ET des joueurs : refus explicite', async () => {
    await expect(service.adminCreateReservations({ ...base, resourceIds: ['c1', 'c2'], playerUserIds: ['u2'] }))
      .rejects.toThrow('MULTI_COURT_NO_PLAYERS');
  });

  it('UN terrain avec un titulaire reste permis — c est la réservation de comptoir', async () => {
    prismaMock.clubMembership.findUnique.mockResolvedValue({ userId: 'u1', clubId: 'club-demo' } as any);
    const res = await service.adminCreateReservations({ ...base, resourceIds: ['c1'], memberUserId: 'u1' });
    expect(res.created).toHaveLength(1);
  });

  it('un terrain inconnu fait échouer TOUT le geste, plutôt que d en poser la moitié', async () => {
    prismaMock.resource.findMany.mockResolvedValue([resource('c1')] as any);
    await expect(service.adminCreateReservations({ ...base, resourceIds: ['c1', 'fantome'] }))
      .rejects.toThrow('RESOURCE_NOT_FOUND');
    expect(prismaMock.reservation.create).not.toHaveBeenCalled();
  });

  it('un terrain d un AUTRE club est refusé', async () => {
    prismaMock.resource.findMany.mockResolvedValue([resource('c1'), resource('c2', 'club-autre')] as any);
    await expect(service.adminCreateReservations({ ...base, resourceIds: ['c1', 'c2'] }))
      .rejects.toThrow('CLUB_MISMATCH');
  });

  it('une fin avant le début est refusée avant toute écriture', async () => {
    await expect(service.adminCreateReservations({ ...base, resourceIds: ['c1'], startTime: '18:30', endTime: '17:00' }))
      .rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.reservation.create).not.toHaveBeenCalled();
  });
});

describe('adminCreateReservations — la course', () => {
  let service: ReservationService;
  beforeEach(() => {
    service = harness();
    prismaMock.resource.findMany.mockResolvedValue([resource('c1'), resource('c2')] as any);
  });

  // Quelqu'un prend le terrain entre notre lecture et notre transaction : le terrain est sauté,
  // mais il est NOMMÉ — « sauté, on ne sait pas pourquoi » n'apprend rien au comptoir.
  it('un terrain pris entre-temps est sauté ET nommé', async () => {
    (prismaMock.reservation.count as jest.Mock).mockImplementation(async (a: any) =>
      (a.where.resourceId === 'c2' ? 1 : 0));
    prismaMock.reservation.findMany
      .mockResolvedValueOnce([] as any)              // la lecture groupée : tout est libre
      .mockResolvedValueOnce([occupant()] as any);   // la relecture après la course

    const res = await service.adminCreateReservations({ ...base, resourceIds: ['c1', 'c2'] });
    expect(res.created).toHaveLength(1);
    expect(res.skipped).toHaveLength(1);
    expect(res.skipped[0].holderName).toBe('Marc Dupont');
  });

  it('une erreur qui n est PAS un conflit remonte, elle ne devient pas un « sauté »', async () => {
    jest.spyOn(service, 'adminCreateReservation').mockRejectedValue(new Error('BOOM'));
    await expect(service.adminCreateReservations({ ...base, resourceIds: ['c1'] })).rejects.toThrow('BOOM');
  });
});
