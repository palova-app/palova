import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { ReservationService } from '../reservation.service';

// Créer/annuler une série change les disponibilités → le micro-cache du club doit être purgé.
const mockInvalidateAvailability = jest.fn();
jest.mock('../availabilityCache', () => ({
  invalidateClubAvailability: (...a: unknown[]) => mockInvalidateAvailability(...a),
}));

// Émission jumelle sur le canal club (grille Réserver en direct).
const mockBroadcast = jest.fn();
const mockBroadcastClub = jest.fn();
jest.mock('../../infra/sse.service', () => ({
  SSEService: { getInstance: jest.fn(() => ({ broadcast: mockBroadcast, broadcastClub: mockBroadcastClub })) },
}));

beforeEach(() => {
  mockInvalidateAvailability.mockReset();
  mockBroadcast.mockReset();
  mockBroadcastClub.mockReset();
});

describe('ReservationService.adminCreateSeries', () => {
  let service: ReservationService;
  beforeEach(() => {
    service = new ReservationService();
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'club-demo', club: { timezone: 'Europe/Paris' } } as any);
    prismaMock.reservationSeries.create.mockResolvedValue({ id: 'ser1' } as any);
    (prismaMock.reservation.create as any).mockImplementation(async (args: any) => ({ id: 'r-' + Math.round(args.data.startTime.getTime() / 1000), ...args.data }));
  });

  it('crée une réservation CONFIRMED par occurrence avec seriesId', async () => {
    prismaMock.reservation.count.mockResolvedValue(0 as any);
    const out = await service.adminCreateSeries({
      clubId: 'club-demo', resourceId: 'res1', type: 'COACHING',
      weekday: 2, startLocal: '18:00', durationMin: 90,
      startDate: '2026-06-02', endDate: '2026-06-16',
    });
    expect(out.created).toBe(3);
    expect(out.skipped).toEqual([]);
    expect(prismaMock.reservation.create).toHaveBeenCalledTimes(3);
    expect(prismaMock.reservation.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'CONFIRMED', type: 'COACHING', seriesId: 'ser1', userId: null }),
    }));
  });

  it('invalide le cache de disponibilités du club après création de série', async () => {
    prismaMock.reservation.count.mockResolvedValue(0 as any);

    await service.adminCreateSeries({
      clubId: 'club-demo', resourceId: 'res1', type: 'COACHING',
      weekday: 2, startLocal: '18:00', durationMin: 90,
      startDate: '2026-06-02', endDate: '2026-06-16',
    });

    expect(mockInvalidateAvailability).toHaveBeenCalledWith('club-demo');
  });

  it('émet slot_confirmed sur le canal club pour chaque occurrence créée', async () => {
    prismaMock.reservation.count.mockResolvedValue(0 as any);

    await service.adminCreateSeries({
      clubId: 'club-demo', resourceId: 'res1', type: 'COACHING',
      weekday: 2, startLocal: '18:00', durationMin: 90,
      startDate: '2026-06-02', endDate: '2026-06-16',
    });

    expect(mockBroadcastClub).toHaveBeenCalledTimes(3); // 3 occurrences
    expect(mockBroadcastClub).toHaveBeenCalledWith('club-demo', expect.objectContaining({ type: 'slot_confirmed' }));
  });

  it('saute les occurrences en conflit et les remonte dans skipped', async () => {
    prismaMock.reservation.count
      .mockResolvedValueOnce(1 as any)
      .mockResolvedValue(0 as any);
    const out = await service.adminCreateSeries({
      clubId: 'club-demo', resourceId: 'res1', type: 'COURT',
      weekday: 2, startLocal: '18:00', durationMin: 90,
      startDate: '2026-06-02', endDate: '2026-06-16',
    });
    expect(out.created).toBe(2);
    expect(out.skipped).toHaveLength(1);
    expect(out.skipped[0].reason).toBe('SLOT_NOT_AVAILABLE');
  });

  it('rejette CLUB_MISMATCH si la ressource est d un autre club', async () => {
    prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'autre', club: { timezone: 'Europe/Paris' } } as any);
    await expect(service.adminCreateSeries({
      clubId: 'club-demo', resourceId: 'res1', type: 'COURT',
      weekday: 2, startLocal: '18:00', durationMin: 90, startDate: '2026-06-02', endDate: '2026-06-16',
    })).rejects.toThrow('CLUB_MISMATCH');
  });

  it('rejette RESOURCE_NOT_FOUND', async () => {
    prismaMock.resource.findUnique.mockResolvedValue(null as any);
    await expect(service.adminCreateSeries({
      clubId: 'club-demo', resourceId: 'res1', type: 'COURT',
      weekday: 2, startLocal: '18:00', durationMin: 90, startDate: '2026-06-02', endDate: '2026-06-16',
    })).rejects.toThrow('RESOURCE_NOT_FOUND');
  });

  it('propage SERIES_TOO_LONG sans rien créer', async () => {
    await expect(service.adminCreateSeries({
      clubId: 'club-demo', resourceId: 'res1', type: 'COURT',
      weekday: 2, startLocal: '18:00', durationMin: 90, startDate: '2026-06-02', endDate: '2027-08-10',
    })).rejects.toThrow('SERIES_TOO_LONG');
    expect(prismaMock.reservationSeries.create).not.toHaveBeenCalled();
  });

  it('persiste excludedDates et fusionne les dates exclues dans skipped avec reason EXCLUDED_PERIOD', async () => {
    prismaMock.reservation.count.mockResolvedValue(0 as any);
    // mardis 02 et 16 juin (09 exclu) entre 02/06 et 16/06.
    const out = await service.adminCreateSeries({
      clubId: 'club-demo', resourceId: 'res1', type: 'COACHING',
      weekday: 2, startLocal: '18:00', durationMin: 90,
      startDate: '2026-06-02', endDate: '2026-06-16',
      excludedPeriods: [{ start: '2026-06-09', end: '2026-06-09' }],
    });
    expect(out.created).toBe(2);
    expect(out.skipped).toEqual([{ start: '2026-06-09', reason: 'EXCLUDED_PERIOD' }]);
    expect(prismaMock.reservationSeries.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ excludedDates: [{ start: '2026-06-09', end: '2026-06-09' }] }),
    }));
  });

  it('gere excludedPeriods et un conflit de creneau simultanement, chacun avec sa raison', async () => {
    // mardis 02, 09, 16 juin. On exclut le 09 (periode) et le 16 a un conflit de reservation
    // existante (SLOT_NOT_AVAILABLE) — seul le 02 est effectivement cree.
    prismaMock.reservation.count
      .mockResolvedValueOnce(0 as any)   // 02/06 : libre
      .mockResolvedValueOnce(1 as any);  // 16/06 : conflit (09/06 est deja filtre par weeklyOccurrences, n'atteint jamais reservation.count)
    const out = await service.adminCreateSeries({
      clubId: 'club-demo', resourceId: 'res1', type: 'COACHING',
      weekday: 2, startLocal: '18:00', durationMin: 90,
      startDate: '2026-06-02', endDate: '2026-06-16',
      excludedPeriods: [{ start: '2026-06-09', end: '2026-06-09' }],
    });
    expect(out.created).toBe(1);
    expect(out.skipped).toHaveLength(2);
    expect(out.skipped).toContainEqual({ start: '2026-06-09', reason: 'EXCLUDED_PERIOD' });
    expect(out.skipped.find((s) => s.reason === 'SLOT_NOT_AVAILABLE')).toBeTruthy();
  });

  it('sans excludedPeriods, persiste un tableau vide', async () => {
    prismaMock.reservation.count.mockResolvedValue(0 as any);
    await service.adminCreateSeries({
      clubId: 'club-demo', resourceId: 'res1', type: 'COACHING',
      weekday: 2, startLocal: '18:00', durationMin: 90,
      startDate: '2026-06-02', endDate: '2026-06-16',
    });
    expect(prismaMock.reservationSeries.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ excludedDates: [] }),
    }));
  });

  it('pose eventSeriesId sur la serie quand il est fourni', async () => {
    prismaMock.reservation.count.mockResolvedValue(0 as any);

    await service.adminCreateSeries({
      clubId: 'club-demo', resourceId: 'court-1', type: 'EVENT',
      weekday: 2, startLocal: '09:00', durationMin: 540,
      startDate: '2026-03-03', endDate: '2026-03-17',
      eventSeriesId: 'evser1',
    });

    expect(prismaMock.reservationSeries.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ eventSeriesId: 'evser1' }),
    }));
  });

  it('sans eventSeriesId, la serie ne le porte pas (retrocompat)', async () => {
    prismaMock.reservation.count.mockResolvedValue(0 as any);

    await service.adminCreateSeries({
      clubId: 'club-demo', resourceId: 'court-1', type: 'COURT',
      weekday: 2, startLocal: '09:00', durationMin: 90,
      startDate: '2026-03-03', endDate: '2026-03-17',
    });

    expect(prismaMock.reservationSeries.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.not.objectContaining({ eventSeriesId: expect.anything() }),
    }));
  });

  it('resolveEventId pose eventId par occurrence, jamais le meme sur deux semaines', async () => {
    prismaMock.reservation.count.mockResolvedValue(0 as any);

    const resolveEventId = jest.fn((startUtc: Date) =>
      startUtc.toISOString().startsWith('2026-03-03') ? 'ev-w1' : 'ev-w2');

    await service.adminCreateSeries({
      clubId: 'club-demo', resourceId: 'court-1', type: 'EVENT',
      weekday: 2, startLocal: '09:00', durationMin: 540,
      startDate: '2026-03-03', endDate: '2026-03-10',
      resolveEventId,
    });

    const calls = (prismaMock.reservation.create as jest.Mock).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0][0].data.eventId).toBe('ev-w1');
    expect(calls[1][0].data.eventId).toBe('ev-w2');
  });

  it('resolveEventId qui rend null laisse eventId absent (pas d occurrence appariee)', async () => {
    prismaMock.reservation.count.mockResolvedValue(0 as any);

    await service.adminCreateSeries({
      clubId: 'club-demo', resourceId: 'court-1', type: 'EVENT',
      weekday: 2, startLocal: '09:00', durationMin: 540,
      startDate: '2026-03-03', endDate: '2026-03-03',
      resolveEventId: () => null,
    });

    expect(prismaMock.reservation.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.not.objectContaining({ eventId: expect.anything() }),
    }));
  });
});

describe('ReservationService.adminExtendSeries', () => {
  let service: ReservationService;
  beforeEach(() => { service = new ReservationService(); });

  const SERIES = {
    id: 'ser1', clubId: 'club-demo', resourceId: 'court-1', type: 'EVENT', title: 'Mêlée',
    weekday: 2, startLocal: '09:00', durationMin: 540,
    startDate: new Date('2026-03-03T00:00:00.000Z'), endDate: new Date('2026-03-10T00:00:00.000Z'),
    excludedDates: [], cancelledAt: null,
  };

  it('SERIES_NOT_FOUND si la serie n existe pas', async () => {
    prismaMock.reservationSeries.findUnique.mockResolvedValue(null as any);
    await expect(service.adminExtendSeries('ser1', 'club-demo', '2026-03-17'))
      .rejects.toThrow('SERIES_NOT_FOUND');
  });

  it('CLUB_MISMATCH si la serie appartient a un autre club', async () => {
    prismaMock.reservationSeries.findUnique.mockResolvedValue({ ...SERIES, clubId: 'autre' } as any);
    await expect(service.adminExtendSeries('ser1', 'club-demo', '2026-03-17'))
      .rejects.toThrow('CLUB_MISMATCH');
  });

  it('SERIES_CANCELLED si la serie est deja annulee', async () => {
    prismaMock.reservationSeries.findUnique.mockResolvedValue({ ...SERIES, cancelledAt: new Date() } as any);
    await expect(service.adminExtendSeries('ser1', 'club-demo', '2026-03-17'))
      .rejects.toThrow('SERIES_CANCELLED');
  });

  it('ne cree que les occurrences APRES la derniere existante, met a jour endDate', async () => {
    prismaMock.reservationSeries.findUnique.mockResolvedValue(SERIES as any);
    prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'club-demo', club: { timezone: 'Europe/Paris' } } as any);
    prismaMock.reservation.findFirst.mockResolvedValue({ startTime: new Date('2026-03-10T08:00:00Z') } as any);
    // Premier appel à count() = existingCount (avant la transaction) ; les suivants sont les
    // comptages de conflit par occurrence du delta — jamais le même mock que existingCount,
    // sinon chaque occurrence se lirait « déjà prise ».
    (prismaMock.reservation.count as jest.Mock).mockResolvedValueOnce(2).mockResolvedValue(0);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    (prismaMock.reservation.create as any).mockImplementation(async (args: any) => ({ id: 'r-new', ...args.data }));

    const res = await service.adminExtendSeries('ser1', 'club-demo', '2026-03-24');

    expect(res.created).toBe(2); // 17 et 24 mars
    expect(prismaMock.reservationSeries.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'ser1' }, data: expect.objectContaining({ endDate: new Date('2026-03-24T00:00:00.000Z') }),
    }));
  });

  it('SERIES_TOO_LONG si existantes + delta depasse 60', async () => {
    prismaMock.reservationSeries.findUnique.mockResolvedValue(SERIES as any);
    prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'club-demo', club: { timezone: 'Europe/Paris' } } as any);
    prismaMock.reservation.findFirst.mockResolvedValue({ startTime: new Date('2026-03-10T08:00:00Z') } as any);
    prismaMock.reservation.count.mockResolvedValue(59 as any);

    await expect(service.adminExtendSeries('ser1', 'club-demo', '2026-03-24'))
      .rejects.toThrow('SERIES_TOO_LONG');
  });

  it('saute une occurrence en conflit et la remonte dans skipped', async () => {
    prismaMock.reservationSeries.findUnique.mockResolvedValue(SERIES as any);
    prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'club-demo', club: { timezone: 'Europe/Paris' } } as any);
    prismaMock.reservation.findFirst.mockResolvedValue({ startTime: new Date('2026-03-10T08:00:00Z') } as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    // Le premier appel à count() est `existingCount` (avant la transaction) ; les suivants sont
    // les comptages de conflit, un par occurrence du delta (17 puis 24 mars).
    (prismaMock.reservation.count as jest.Mock)
      .mockResolvedValueOnce(2)  // existingCount
      .mockResolvedValueOnce(1)  // conflit sur l'occurrence du 17
      .mockResolvedValueOnce(0); // libre le 24
    (prismaMock.reservation.create as any).mockImplementation(async (args: any) => ({ id: 'r-new', ...args.data }));

    const res = await service.adminExtendSeries('ser1', 'club-demo', '2026-03-24');

    expect(res.created).toBe(1);
    expect(res.skipped).toEqual([expect.objectContaining({ reason: 'SLOT_NOT_AVAILABLE' })]);
  });

  it('resolveEventId appelee par occurrence du delta seulement', async () => {
    prismaMock.reservationSeries.findUnique.mockResolvedValue(SERIES as any);
    prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'club-demo', club: { timezone: 'Europe/Paris' } } as any);
    prismaMock.reservation.findFirst.mockResolvedValue({ startTime: new Date('2026-03-10T08:00:00Z') } as any);
    (prismaMock.reservation.count as jest.Mock).mockResolvedValueOnce(2).mockResolvedValue(0);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    (prismaMock.reservation.create as any).mockImplementation(async (args: any) => ({ id: 'r-new', ...args.data }));

    const resolveEventId = jest.fn(() => 'ev-w3');
    await service.adminExtendSeries('ser1', 'club-demo', '2026-03-24', resolveEventId);

    expect(resolveEventId).toHaveBeenCalledTimes(2);
    const calls = (prismaMock.reservation.create as jest.Mock).mock.calls;
    expect(calls[0][0].data.eventId).toBe('ev-w3');
  });

  it('emet slot_confirmed et invalide le cache pour chaque occurrence creee', async () => {
    prismaMock.reservationSeries.findUnique.mockResolvedValue(SERIES as any);
    prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'club-demo', club: { timezone: 'Europe/Paris' } } as any);
    prismaMock.reservation.findFirst.mockResolvedValue({ startTime: new Date('2026-03-10T08:00:00Z') } as any);
    prismaMock.reservation.count.mockResolvedValue(0 as any);
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    (prismaMock.reservation.create as any).mockImplementation(async (args: any) => ({ id: 'r-new', ...args.data }));

    await service.adminExtendSeries('ser1', 'club-demo', '2026-03-17');

    expect(mockInvalidateAvailability).toHaveBeenCalledWith('club-demo');
    expect(mockBroadcastClub).toHaveBeenCalledWith('club-demo', expect.objectContaining({ type: 'slot_confirmed' }));
  });
});

describe('ReservationService.adminCancelSeries', () => {
  let service: ReservationService;
  beforeEach(() => {
    service = new ReservationService();
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
  });

  it('annule les occurrences futures et clôt la série', async () => {
    prismaMock.reservationSeries.findUnique.mockResolvedValue({ id: 'ser1', clubId: 'club-demo' } as any);
    prismaMock.reservation.findMany.mockResolvedValue([
      { id: 'r1', resourceId: 'res1', startTime: new Date('2999-01-01T10:00:00Z'), endTime: new Date('2999-01-01T11:00:00Z') },
    ] as any);
    prismaMock.reservation.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.reservationSeries.update.mockResolvedValue({ id: 'ser1' } as any);

    const out = await service.adminCancelSeries('ser1', 'club-demo');
    expect(out.cancelled).toBe(1);
    expect(prismaMock.reservation.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'CANCELLED' }),
    }));
    expect(prismaMock.reservationSeries.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'ser1' },
      data: expect.objectContaining({ cancelledAt: expect.any(Date) }),
    }));
  });

  it("invalide le cache de disponibilités du club après annulation d'une série", async () => {
    prismaMock.reservationSeries.findUnique.mockResolvedValue({ id: 'ser1', clubId: 'club-demo' } as any);
    prismaMock.reservation.findMany.mockResolvedValue([
      { id: 'r1', resourceId: 'res1', startTime: new Date('2999-01-01T10:00:00Z'), endTime: new Date('2999-01-01T11:00:00Z') },
    ] as any);
    prismaMock.reservation.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.reservationSeries.update.mockResolvedValue({ id: 'ser1' } as any);

    await service.adminCancelSeries('ser1', 'club-demo');

    expect(mockInvalidateAvailability).toHaveBeenCalledWith('club-demo');
  });

  it("émet slot_released sur le canal club à l'annulation d'une série", async () => {
    prismaMock.reservationSeries.findUnique.mockResolvedValue({ id: 'ser1', clubId: 'club-demo' } as any);
    prismaMock.reservation.findMany.mockResolvedValue([
      { id: 'r1', resourceId: 'res1', startTime: new Date('2999-01-01T10:00:00Z'), endTime: new Date('2999-01-01T11:00:00Z') },
    ] as any);
    prismaMock.reservation.updateMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.reservationSeries.update.mockResolvedValue({ id: 'ser1' } as any);

    await service.adminCancelSeries('ser1', 'club-demo');

    expect(mockBroadcastClub).toHaveBeenCalledWith('club-demo', expect.objectContaining({ type: 'slot_released', reservationId: 'r1' }));
  });

  it('rejette SERIES_NOT_FOUND', async () => {
    prismaMock.reservationSeries.findUnique.mockResolvedValue(null as any);
    await expect(service.adminCancelSeries('ser1', 'club-demo')).rejects.toThrow('SERIES_NOT_FOUND');
  });

  it('rejette CLUB_MISMATCH', async () => {
    prismaMock.reservationSeries.findUnique.mockResolvedValue({ id: 'ser1', clubId: 'autre' } as any);
    await expect(service.adminCancelSeries('ser1', 'club-demo')).rejects.toThrow('CLUB_MISMATCH');
  });
});

describe('ReservationService.adminAddExclusionPeriod', () => {
  let service: ReservationService;
  beforeEach(() => { service = new ReservationService(); });

  it('SERIES_NOT_FOUND si la série n\'existe pas', async () => {
    prismaMock.reservationSeries.findUnique.mockResolvedValue(null);
    await expect(service.adminAddExclusionPeriod('missing', 'club-demo', { start: '2026-12-20', end: '2027-01-05' }))
      .rejects.toThrow('SERIES_NOT_FOUND');
  });

  it('CLUB_MISMATCH si la série appartient à un autre club', async () => {
    prismaMock.reservationSeries.findUnique.mockResolvedValue({ id: 'ser1', clubId: 'autre', excludedDates: [] } as any);
    await expect(service.adminAddExclusionPeriod('ser1', 'club-demo', { start: '2026-12-20', end: '2027-01-05' }))
      .rejects.toThrow('CLUB_MISMATCH');
  });

  it('SERIES_CANCELLED si la série est déjà annulée', async () => {
    prismaMock.reservationSeries.findUnique.mockResolvedValue({ id: 'ser1', clubId: 'club-demo', excludedDates: [], cancelledAt: new Date() } as any);
    await expect(service.adminAddExclusionPeriod('ser1', 'club-demo', { start: '2026-12-20', end: '2027-01-05' }))
      .rejects.toThrow('SERIES_CANCELLED');
  });

  it('VALIDATION_ERROR si end < start', async () => {
    prismaMock.reservationSeries.findUnique.mockResolvedValue({ id: 'ser1', clubId: 'club-demo', resourceId: 'res1', excludedDates: [] } as any);
    await expect(service.adminAddExclusionPeriod('ser1', 'club-demo', { start: '2027-01-05', end: '2026-12-20' }))
      .rejects.toThrow('VALIDATION_ERROR');
  });

  it('ajoute la période, annule les réservations futures dans la fenêtre, libère lock + SSE + cache', async () => {
    prismaMock.reservationSeries.findUnique.mockResolvedValue({
      id: 'ser1', clubId: 'club-demo', resourceId: 'res1', excludedDates: [],
    } as any);
    prismaMock.resource.findUnique.mockResolvedValue({ club: { timezone: 'Europe/Paris' } } as any);
    prismaMock.reservationSeries.update.mockResolvedValue({} as any);
    prismaMock.reservation.findMany.mockResolvedValue([
      { id: 'r1', resourceId: 'res1', startTime: new Date('2999-01-01T10:00:00Z'), endTime: new Date('2999-01-01T11:00:00Z') },
    ] as any);
    prismaMock.reservation.updateMany.mockResolvedValue({ count: 1 } as any);

    const result = await service.adminAddExclusionPeriod('ser1', 'club-demo', { start: '2026-12-20', end: '2027-01-05' });

    expect(result.cancelled).toBe(1);
    expect(prismaMock.reservationSeries.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'ser1' },
      data: { excludedDates: [{ start: '2026-12-20', end: '2027-01-05' }] },
    }));
    expect(prismaMock.reservation.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        seriesId: 'ser1',
        status: { not: 'CANCELLED' },
        startTime: expect.objectContaining({ gt: expect.any(Date), gte: expect.any(Date), lte: expect.any(Date) }),
      }),
    }));
    expect(prismaMock.reservation.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: { in: ['r1'] }, status: { not: 'CANCELLED' } },
      data: expect.objectContaining({ status: 'CANCELLED' }),
    }));
    expect(mockInvalidateAvailability).toHaveBeenCalledWith('club-demo');
    expect(mockBroadcastClub).toHaveBeenCalledWith('club-demo', expect.objectContaining({ type: 'slot_released', reservationId: 'r1' }));
  });

  it('ne touche à rien si aucune réservation future ne tombe dans la période (cancelled: 0)', async () => {
    prismaMock.reservationSeries.findUnique.mockResolvedValue({
      id: 'ser1', clubId: 'club-demo', resourceId: 'res1', excludedDates: [],
    } as any);
    prismaMock.resource.findUnique.mockResolvedValue({ club: { timezone: 'Europe/Paris' } } as any);
    prismaMock.reservationSeries.update.mockResolvedValue({} as any);
    prismaMock.reservation.findMany.mockResolvedValue([]);

    const result = await service.adminAddExclusionPeriod('ser1', 'club-demo', { start: '2026-12-20', end: '2027-01-05' });
    expect(result.cancelled).toBe(0);
    expect(prismaMock.reservation.updateMany).not.toHaveBeenCalled();
  });

  it('ne réécrit pas excludedDates si la période exacte est déjà stockée, mais annule quand même les réservations dans la fenêtre', async () => {
    prismaMock.reservationSeries.findUnique.mockResolvedValue({
      id: 'ser1', clubId: 'club-demo', resourceId: 'res1',
      excludedDates: [{ start: '2026-12-20', end: '2027-01-05' }],
    } as any);
    prismaMock.resource.findUnique.mockResolvedValue({ club: { timezone: 'Europe/Paris' } } as any);
    prismaMock.reservation.findMany.mockResolvedValue([
      { id: 'r1', resourceId: 'res1', startTime: new Date('2999-01-01T10:00:00Z'), endTime: new Date('2999-01-01T11:00:00Z') },
    ] as any);
    prismaMock.reservation.updateMany.mockResolvedValue({ count: 1 } as any);

    const result = await service.adminAddExclusionPeriod('ser1', 'club-demo', { start: '2026-12-20', end: '2027-01-05' });

    expect(prismaMock.reservationSeries.update).not.toHaveBeenCalled();
    expect(result.cancelled).toBe(1);
  });
});

describe('ReservationService.adminGetSeriesDetail', () => {
  let service: ReservationService;
  beforeEach(() => { service = new ReservationService(); });

  it('renvoie les périodes déjà exclues', async () => {
    prismaMock.reservationSeries.findUnique.mockResolvedValue({
      clubId: 'club-demo', excludedDates: [{ start: '2026-12-20', end: '2027-01-05' }],
    } as any);
    const result = await service.adminGetSeriesDetail('ser1', 'club-demo');
    expect(result).toEqual({ excludedDates: [{ start: '2026-12-20', end: '2027-01-05' }] });
  });

  it('SERIES_NOT_FOUND / CLUB_MISMATCH', async () => {
    prismaMock.reservationSeries.findUnique.mockResolvedValue(null);
    await expect(service.adminGetSeriesDetail('missing', 'club-demo')).rejects.toThrow('SERIES_NOT_FOUND');
    prismaMock.reservationSeries.findUnique.mockResolvedValue({ clubId: 'autre', excludedDates: [] } as any);
    await expect(service.adminGetSeriesDetail('ser1', 'club-demo')).rejects.toThrow('CLUB_MISMATCH');
  });
});

describe('adminCreateSeries — cours', () => {
  let reservationService: ReservationService;
  beforeEach(() => {
    reservationService = new ReservationService();
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
  });

  it('persiste les params cours sur la série et crée un Lesson par occurrence', async () => {
    prismaMock.resource.findUnique.mockResolvedValue({ id: 'r1', clubId: 'club-demo', club: { timezone: 'Europe/Paris' } } as any);
    prismaMock.reservationSeries.create.mockResolvedValue({ id: 's1' } as any);
    prismaMock.reservation.count.mockResolvedValue(0);
    prismaMock.reservation.create.mockResolvedValue({ id: 'res1', startTime: new Date('2026-09-01T16:00:00Z') } as any);
    prismaMock.lesson.create.mockResolvedValue({ id: 'l1' } as any);

    const res = await reservationService.adminCreateSeries({
      clubId: 'club-demo', resourceId: 'r1', type: 'COACHING', title: 'Cours',
      weekday: 2, startLocal: '18:00', durationMin: 60,
      startDate: '2026-09-01', endDate: '2026-09-15',
      lessonParams: { coachId: 'c1', capacity: 4, lessonKind: 'COLLECTIVE', allowSelfEnroll: false, enrollmentMode: 'SERIES' },
    });

    expect(prismaMock.reservationSeries.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({
        coachId: 'c1', capacity: 4, lessonKind: 'COLLECTIVE', allowSelfEnroll: false, enrollmentMode: 'SERIES',
      }) }),
    );
    expect(prismaMock.lesson.create).toHaveBeenCalledTimes(res.created);
    expect(prismaMock.lesson.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({
        reservationId: 'res1', clubId: 'club-demo', coachId: 'c1', capacity: 4,
        lessonKind: 'COLLECTIVE', allowSelfEnroll: false, seriesId: 's1',
      }) }),
    );
  });

  it('sans lessonParams : aucune création de Lesson (rétrocompat Lot 1)', async () => {
    prismaMock.resource.findUnique.mockResolvedValue({ id: 'r1', clubId: 'club-demo', club: { timezone: 'Europe/Paris' } } as any);
    prismaMock.reservationSeries.create.mockResolvedValue({ id: 's1' } as any);
    prismaMock.reservation.count.mockResolvedValue(0);
    prismaMock.reservation.create.mockResolvedValue({ id: 'res1', startTime: new Date() } as any);
    await reservationService.adminCreateSeries({
      clubId: 'club-demo', resourceId: 'r1', type: 'COURT',
      weekday: 2, startLocal: '18:00', durationMin: 60, startDate: '2026-09-01', endDate: '2026-09-08',
    });
    expect(prismaMock.lesson.create).not.toHaveBeenCalled();
  });
});

describe('adminCreateReservation — cours ponctuel', () => {
  let reservationService: ReservationService;
  beforeEach(() => {
    reservationService = new ReservationService();
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    // La création rend la forme ENRICHIE : elle relit la réservation après le commit.
    jest.spyOn(reservationService as any, 'loadClubReservation')
      .mockImplementation(async (id: unknown) => ({ id }));
  });

  it('crée un Lesson 1-pour-1 quand lessonParams fourni', async () => {
    prismaMock.resource.findUnique.mockResolvedValue({ id: 'r1', clubId: 'club-demo', club: { timezone: 'Europe/Paris' } } as any);
    prismaMock.reservation.count.mockResolvedValue(0);
    prismaMock.reservation.create.mockResolvedValue({ id: 'res9', startTime: new Date('2026-09-01T16:00:00Z'), endTime: new Date('2026-09-01T17:00:00Z') } as any);
    prismaMock.lesson.create.mockResolvedValue({ id: 'l9' } as any);

    await reservationService.adminCreateReservation({
      clubId: 'club-demo', resourceId: 'r1', date: '2026-09-01', startTime: '18:00', endTime: '19:00',
      type: 'COACHING', title: 'Cours perso',
      lessonParams: { coachId: 'c1', capacity: 1, lessonKind: 'INDIVIDUAL', allowSelfEnroll: false },
    });
    expect(prismaMock.lesson.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      reservationId: 'res9', clubId: 'club-demo', coachId: 'c1', capacity: 1, lessonKind: 'INDIVIDUAL', allowSelfEnroll: false, seriesId: null,
    }) }));
  });

  it('sans lessonParams : pas de Lesson (réservation simple)', async () => {
    prismaMock.resource.findUnique.mockResolvedValue({ id: 'r1', clubId: 'club-demo', club: { timezone: 'Europe/Paris' } } as any);
    prismaMock.reservation.count.mockResolvedValue(0);
    prismaMock.reservation.create.mockResolvedValue({ id: 'res10', startTime: new Date(), endTime: new Date() } as any);
    await reservationService.adminCreateReservation({
      clubId: 'club-demo', resourceId: 'r1', date: '2026-09-01', startTime: '18:00', endTime: '19:00', type: 'COURT',
    });
    expect(prismaMock.lesson.create).not.toHaveBeenCalled();
  });

  it('rejette VALIDATION_ERROR si type != COACHING avec lessonParams', async () => {
    prismaMock.resource.findUnique.mockResolvedValue({ id: 'r1', clubId: 'club-demo', club: { timezone: 'Europe/Paris' } } as any);
    await expect(reservationService.adminCreateReservation({
      clubId: 'club-demo', resourceId: 'r1', date: '2026-09-01', startTime: '18:00', endTime: '19:00',
      type: 'COURT',
      lessonParams: { coachId: 'c1', capacity: 1, lessonKind: 'INDIVIDUAL', allowSelfEnroll: false },
    })).rejects.toThrow('VALIDATION_ERROR');
  });

  it('rejette VALIDATION_ERROR si capacity < 1', async () => {
    prismaMock.resource.findUnique.mockResolvedValue({ id: 'r1', clubId: 'club-demo', club: { timezone: 'Europe/Paris' } } as any);
    await expect(reservationService.adminCreateReservation({
      clubId: 'club-demo', resourceId: 'r1', date: '2026-09-01', startTime: '18:00', endTime: '19:00',
      type: 'COACHING',
      lessonParams: { coachId: 'c1', capacity: 0, lessonKind: 'INDIVIDUAL', allowSelfEnroll: false },
    })).rejects.toThrow('VALIDATION_ERROR');
  });
});
