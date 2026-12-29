import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { CourtBlockService } from '../courtBlock.service';
import { ReservationService } from '../reservation.service';

const mockBroadcast = jest.fn();
const mockBroadcastClub = jest.fn();
jest.mock('../../infra/sse.service', () => ({
  SSEService: { getInstance: jest.fn(() => ({ broadcast: mockBroadcast, broadcastClub: mockBroadcastClub })) },
}));

const notifyFreedSlotsMock = jest.fn().mockResolvedValue([]);
jest.mock('../../alert/slotAlert.service', () => ({
  SlotAlertService: jest.fn().mockImplementation(() => ({ notifyFreedSlots: notifyFreedSlotsMock })),
}));

const mockInvalidateAvailability = jest.fn();
jest.mock('../availabilityCache', () => ({
  invalidateClubAvailability: (...a: unknown[]) => mockInvalidateAvailability(...a),
}));

// ⚠️ `ReservationService` n'est PAS mockée en module ici : ce fichier a aussi besoin du VRAI
// `ReservationService.prototype.adminCreateSeries`/`adminExtendSeries` pour les tests de séries
// de blocage (Task 5/6) — un `jest.mock` de module les aurait tous remplacés par des stubs. Les
// méthodes utilisées par `CourtBlockService` (`adminCancelReservation`, `adminCreateSeries`) sont
// espionnées au cas par cas via `jest.spyOn(ReservationService.prototype, ...)`.
let adminCancelMock: jest.SpyInstance;

const TOURNAMENT = {
  id: 't1', clubId: 'club-demo', name: 'Open de printemps', clubSportId: 'cs-padel',
  startTime: new Date('2026-03-14T08:00:00Z'), // 09:00 Paris
  endTime:   new Date('2026-03-15T17:00:00Z'), // 18:00 Paris
};

const service = () => new CourtBlockService();
const host = { kind: 'tournament' as const, id: 't1' };
const input = { resourceIds: ['c1', 'c2'], fromHm: '09:00', toHm: '18:00' };

/** Décor minimal : club, épreuve, terrains actifs, transaction passante. */
function decor(over: { busy?: unknown[]; existing?: unknown[] } = {}) {
  prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', timezone: 'Europe/Paris' } as any);
  prismaMock.tournament.findFirst.mockResolvedValue(TOURNAMENT as any);
  prismaMock.resource.findMany.mockResolvedValue([
    { id: 'c1', name: 'Court 1', clubId: 'club-demo', isActive: true, clubSportId: 'cs-padel' },
    { id: 'c2', name: 'Court 2', clubId: 'club-demo', isActive: true, clubSportId: 'cs-padel' },
  ] as any);
  prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
  // Blocages déjà posés par cette épreuve (libérés avant de reposer) VS résas déjà là (occupants).
  prismaMock.reservation.findMany.mockImplementation((async (args: any) => {
    if (args?.where?.tournamentId || args?.where?.eventId) return (over.existing ?? []) as any;
    if (args?.where?.id) return (over.busy ?? []) as any; // les résas citées par freeConflicts
    return (over.busy ?? []) as any;
  }) as any);
  prismaMock.reservation.updateMany.mockResolvedValue({ count: (over.existing ?? []).length } as any);
  let n = 0;
  prismaMock.reservation.create.mockImplementation((async (args: any) => ({
    id: `b${++n}`,
    resourceId: args.data.resourceId,
    startTime: args.data.startTime,
    endTime: args.data.endTime,
  })) as any);
}

beforeEach(() => {
  mockBroadcast.mockReset();
  mockBroadcastClub.mockReset();
  notifyFreedSlotsMock.mockReset().mockResolvedValue([]);
  mockInvalidateAvailability.mockReset();
  adminCancelMock = jest.spyOn(ReservationService.prototype, 'adminCancelReservation')
    .mockResolvedValue({ id: 'x', refunded: [] } as any);
});

afterEach(() => { adminCancelMock?.mockRestore(); });

describe('CourtBlockService.setCourtBlocks', () => {
  it('pose un blocage par jour et par terrain, du bon type, a 0 EUR, sans joueur', async () => {
    decor();
    const res = await service().setCourtBlocks('club-demo', host, input);

    expect(res.created).toBe(4);
    expect(res.requested).toBe(4);
    expect(res.conflicts).toEqual([]);
    expect(prismaMock.reservation.create).toHaveBeenCalledTimes(4);
    expect(prismaMock.reservation.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        status: 'CONFIRMED', type: 'TOURNAMENT', userId: null,
        title: 'Open de printemps', tournamentId: 't1', eventId: null,
        visibility: 'PRIVATE',
      }),
    }));
  });

  it('saute un creneau deja pris et le REND, avec le nom du titulaire et le montant encaisse', async () => {
    decor({ busy: [{
      id: 'r-marc', resourceId: 'c2', status: 'CONFIRMED',
      startTime: new Date('2026-03-14T08:00:00Z'), endTime: new Date('2026-03-14T09:30:00Z'),
      user: { firstName: 'Marc', lastName: 'Dupont' },
      participants: [{ id: 'p1' }],
      payments: [{ amount: '25.00', refundedAmount: '0.00' }],
    }] });

    const res = await service().setCourtBlocks('club-demo', host, input);

    expect(res.created).toBe(3);
    expect(res.conflicts).toEqual([expect.objectContaining({
      resourceId: 'c2', reservationId: 'r-marc', status: 'CONFIRMED',
      holderName: 'Marc Dupont', playerCount: 1, paidCents: 2500,
    })]);
  });

  it('dit « reservation du club » quand le creneau pris n a pas de joueur', async () => {
    decor({ busy: [{
      id: 'r-maint', resourceId: 'c1', status: 'CONFIRMED',
      startTime: new Date('2026-03-14T08:00:00Z'), endTime: new Date('2026-03-14T17:00:00Z'),
      user: null, participants: [], payments: [],
    }] });

    const res = await service().setCourtBlocks('club-demo', host, input);

    expect(res.conflicts[0]).toEqual(expect.objectContaining({ holderName: null, playerCount: 0, paidCents: 0 }));
  });

  it('compte une tenue de place PENDING comme conflit', async () => {
    decor({ busy: [{
      id: 'r-hold', resourceId: 'c1', status: 'PENDING',
      startTime: new Date('2026-03-14T08:00:00Z'), endTime: new Date('2026-03-14T09:30:00Z'),
      user: { firstName: 'Lucie', lastName: 'Bar' }, participants: [], payments: [],
    }] });

    const res = await service().setCourtBlocks('club-demo', host, input);

    expect(res.conflicts[0]).toEqual(expect.objectContaining({ reservationId: 'r-hold', status: 'PENDING' }));
  });

  it('libere les blocages existants AVANT de reposer (idempotence)', async () => {
    decor({ existing: [
      { id: 'old1', resourceId: 'c1', startTime: new Date('2026-03-10T08:00:00Z'), endTime: new Date('2026-03-10T17:00:00Z') },
    ] });

    await service().setCourtBlocks('club-demo', host, input);

    expect(prismaMock.reservation.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tournamentId: 't1', status: { not: 'CANCELLED' } }),
      data: expect.objectContaining({ status: 'CANCELLED' }),
    }));
  });

  it('n annonce PAS un creneau libere puis immediatement rebloqué', async () => {
    // L'ancien blocage porte exactement l'intervalle qu'on repose.
    decor({ existing: [
      { id: 'old1', resourceId: 'c1', startTime: new Date('2026-03-14T08:00:00Z'), endTime: new Date('2026-03-14T17:00:00Z') },
      { id: 'old2', resourceId: 'c9', startTime: new Date('2026-03-14T08:00:00Z'), endTime: new Date('2026-03-14T17:00:00Z') },
    ] });

    await service().setCourtBlocks('club-demo', host, input);

    // Seul c9 (terrain décoché) est réellement rendu à la vente.
    expect(notifyFreedSlotsMock).toHaveBeenCalledTimes(1);
    expect(notifyFreedSlotsMock).toHaveBeenCalledWith('club-demo', [
      expect.objectContaining({ resourceId: 'c9' }),
    ]);
  });

  it('invalide le cache de disponibilites du club, une seule fois', async () => {
    decor();
    await service().setCourtBlocks('club-demo', host, input);
    expect(mockInvalidateAvailability).toHaveBeenCalledWith('club-demo');
    expect(mockInvalidateAvailability).toHaveBeenCalledTimes(1);
  });

  it('emet slot_confirmed par blocage cree, sur le terrain ET sur le canal club', async () => {
    decor();
    await service().setCourtBlocks('club-demo', host, input);
    expect(mockBroadcast).toHaveBeenCalledWith('c1', expect.objectContaining({ type: 'slot_confirmed' }));
    expect(mockBroadcastClub).toHaveBeenCalledWith('club-demo', expect.objectContaining({ type: 'slot_confirmed' }));
  });

  it('leve END_TIME_REQUIRED si l epreuve n a pas d heure de fin', async () => {
    decor();
    prismaMock.tournament.findFirst.mockResolvedValue({ ...TOURNAMENT, endTime: null } as any);
    await expect(service().setCourtBlocks('club-demo', host, input)).rejects.toThrow('END_TIME_REQUIRED');
  });

  it('leve TOURNAMENT_NOT_FOUND si l epreuve n est pas celle du club', async () => {
    decor();
    prismaMock.tournament.findFirst.mockResolvedValue(null as any);
    await expect(service().setCourtBlocks('club-demo', host, input)).rejects.toThrow('TOURNAMENT_NOT_FOUND');
  });

  it('leve RESOURCE_NOT_FOUND si un terrain demande n est pas un terrain actif du club', async () => {
    decor();
    prismaMock.resource.findMany.mockResolvedValue([
      { id: 'c1', name: 'Court 1', clubId: 'club-demo', isActive: true, clubSportId: 'cs-padel' },
    ] as any);
    await expect(service().setCourtBlocks('club-demo', host, input)).rejects.toThrow('RESOURCE_NOT_FOUND');
  });

  it('aucun terrain : libere tout et ne cree rien', async () => {
    decor({ existing: [
      { id: 'old1', resourceId: 'c1', startTime: new Date('2026-03-14T08:00:00Z'), endTime: new Date('2026-03-14T17:00:00Z') },
    ] });
    const res = await service().setCourtBlocks('club-demo', host, { ...input, resourceIds: [] });
    expect(res.created).toBe(0);
    expect(prismaMock.reservation.create).not.toHaveBeenCalled();
    expect(notifyFreedSlotsMock).toHaveBeenCalledWith('club-demo', [expect.objectContaining({ resourceId: 'c1' })]);
  });
});

describe('CourtBlockService.releaseCourtBlocks', () => {
  it('annule les blocages de l epreuve, emet slot_released et annonce les creneaux liberes', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', timezone: 'Europe/Paris' } as any);
    prismaMock.reservation.findMany.mockResolvedValue([
      { id: 'b1', resourceId: 'c1', startTime: new Date('2026-03-14T08:00:00Z'), endTime: new Date('2026-03-14T17:00:00Z') },
      { id: 'b2', resourceId: 'c2', startTime: new Date('2026-03-14T08:00:00Z'), endTime: new Date('2026-03-14T17:00:00Z') },
    ] as any);
    prismaMock.reservation.updateMany.mockResolvedValue({ count: 2 } as any);

    const res = await service().releaseCourtBlocks('club-demo', host);

    expect(res.released).toBe(2);
    expect(prismaMock.reservation.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tournamentId: 't1', status: { not: 'CANCELLED' } }),
      data: expect.objectContaining({ status: 'CANCELLED' }),
    }));
    expect(mockBroadcast).toHaveBeenCalledWith('c1', expect.objectContaining({ type: 'slot_released', reservationId: 'b1' }));
    expect(mockInvalidateAvailability).toHaveBeenCalledWith('club-demo');
    // ⚠️ UN appel avec la liste complète, jamais un par créneau.
    expect(notifyFreedSlotsMock).toHaveBeenCalledTimes(1);
    expect(notifyFreedSlotsMock).toHaveBeenCalledWith('club-demo', [
      expect.objectContaining({ resourceId: 'c1' }),
      expect.objectContaining({ resourceId: 'c2' }),
    ]);
  });

  it('ne fait rien et n annonce rien quand l epreuve n a aucun blocage', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', timezone: 'Europe/Paris' } as any);
    prismaMock.reservation.findMany.mockResolvedValue([] as any);

    const res = await service().releaseCourtBlocks('club-demo', host);

    expect(res.released).toBe(0);
    expect(prismaMock.reservation.updateMany).not.toHaveBeenCalled();
    expect(notifyFreedSlotsMock).not.toHaveBeenCalled();
    expect(mockInvalidateAvailability).not.toHaveBeenCalled();
  });

  it('n echoue pas si le club a disparu (cascade de suppression)', async () => {
    prismaMock.club.findUnique.mockResolvedValue(null as any);
    await expect(service().releaseCourtBlocks('club-demo', host)).resolves.toEqual({ released: 0 });
  });
});

describe('CourtBlockService.listCourtBlocks', () => {
  const twoDays = [
    { id: 'b1', resourceId: 'c1', startTime: new Date('2026-03-14T08:00:00Z'), endTime: new Date('2026-03-14T17:00:00Z') },
    { id: 'b2', resourceId: 'c2', startTime: new Date('2026-03-14T08:00:00Z'), endTime: new Date('2026-03-14T17:00:00Z') },
    { id: 'b3', resourceId: 'c1', startTime: new Date('2026-03-15T08:00:00Z'), endTime: new Date('2026-03-15T17:00:00Z') },
    { id: 'b4', resourceId: 'c2', startTime: new Date('2026-03-15T08:00:00Z'), endTime: new Date('2026-03-15T17:00:00Z') },
  ];

  it('derive terrains, plage horaire et jours depuis les blocages', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', timezone: 'Europe/Paris' } as any);
    prismaMock.tournament.findFirst.mockResolvedValue(TOURNAMENT as any);
    prismaMock.reservation.findMany.mockResolvedValue(twoDays as any);

    const res = await service().listCourtBlocks('club-demo', host);

    expect(res.resourceIds).toEqual(['c1', 'c2']);
    expect(res.fromHm).toBe('09:00');
    expect(res.toHm).toBe('18:00');
    expect(res.days).toEqual(['2026-03-14', '2026-03-15']);
    expect(res.stale).toBe(false);
    expect(res.blocks).toHaveLength(4);
  });

  it('stale quand les jours couverts ne sont plus ceux de l epreuve', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', timezone: 'Europe/Paris' } as any);
    // Le tournoi a été décalé d'une semaine, les blocages sont restés sur les anciens jours.
    prismaMock.tournament.findFirst.mockResolvedValue({
      ...TOURNAMENT,
      startTime: new Date('2026-03-21T08:00:00Z'),
      endTime: new Date('2026-03-22T17:00:00Z'),
    } as any);
    prismaMock.reservation.findMany.mockResolvedValue(twoDays as any);

    const res = await service().listCourtBlocks('club-demo', host);

    expect(res.stale).toBe(true);
  });

  it('stale quand l heure de fin a ete effacee', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', timezone: 'Europe/Paris' } as any);
    prismaMock.tournament.findFirst.mockResolvedValue({ ...TOURNAMENT, endTime: null } as any);
    prismaMock.reservation.findMany.mockResolvedValue(twoDays as any);

    expect((await service().listCourtBlocks('club-demo', host)).stale).toBe(true);
  });

  it('sans blocage : rien de selectionne, la plage pre-remplie de l epreuve, jamais stale', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', timezone: 'Europe/Paris' } as any);
    prismaMock.tournament.findFirst.mockResolvedValue(TOURNAMENT as any);
    prismaMock.reservation.findMany.mockResolvedValue([] as any);

    const res = await service().listCourtBlocks('club-demo', host);

    expect(res.resourceIds).toEqual([]);
    expect(res.days).toEqual([]);
    expect(res.stale).toBe(false);
    expect(res.fromHm).toBe('09:00'); // defaultWindow de l'épreuve
    expect(res.toHm).toBe('18:00');
  });
});

describe('CourtBlockService.freeConflicts', () => {
  const marc = {
    id: 'r-marc', resourceId: 'c2', status: 'CONFIRMED',
    startTime: new Date('2026-03-14T08:00:00Z'), endTime: new Date('2026-03-14T09:30:00Z'),
    user: { firstName: 'Marc', lastName: 'Dupont' }, participants: [], payments: [],
  };
  const hold = {
    id: 'r-hold', resourceId: 'c1', status: 'PENDING',
    startTime: new Date('2026-03-14T08:00:00Z'), endTime: new Date('2026-03-14T09:30:00Z'),
    user: { firstName: 'Lucie', lastName: 'Bar' }, participants: [], payments: [],
  };

  it('annule la resa citee avec remboursement FORCE, puis repose les blocages', async () => {
    decor({ busy: [marc] });
    const res = await service().freeConflicts('club-demo', host, ['r-marc'], input);

    expect(adminCancelMock).toHaveBeenCalledWith('r-marc', 'club-demo', { alwaysRefund: true });
    // La repose a bien eu lieu : `setCourtBlocks` a été rejoué.
    expect(prismaMock.reservation.create).toHaveBeenCalled();
    expect(res).toEqual(expect.objectContaining({ requested: 4 }));
  });

  it('annule AVANT de reposer', async () => {
    decor({ busy: [marc] });
    const order: string[] = [];
    adminCancelMock.mockImplementation(async () => { order.push('cancel'); return { id: 'x', refunded: [] }; });
    prismaMock.reservation.create.mockImplementation((async (args: any) => {
      order.push('create');
      return { id: 'b', resourceId: args.data.resourceId, startTime: args.data.startTime, endTime: args.data.endTime };
    }) as any);

    await service().freeConflicts('club-demo', host, ['r-marc'], input);

    expect(order[0]).toBe('cancel');
    expect(order).toContain('create');
  });

  it('ne touche JAMAIS une tenue de place PENDING (rien a rembourser, elle expire seule)', async () => {
    decor({ busy: [hold] });
    await service().freeConflicts('club-demo', host, ['r-hold'], input);
    expect(adminCancelMock).not.toHaveBeenCalled();
  });

  it('refuse une resa qui ne chevauche aucun creneau de l epreuve', async () => {
    decor({ busy: [] });
    prismaMock.reservation.findMany.mockImplementation((async (args: any) => {
      if (args?.where?.tournamentId) return [] as any;
      if (args?.where?.id) return [{ ...marc, id: 'r-ailleurs', startTime: new Date('2026-05-01T08:00:00Z'), endTime: new Date('2026-05-01T09:30:00Z') }] as any;
      return [] as any;
    }) as any);

    await expect(service().freeConflicts('club-demo', host, ['r-ailleurs'], input))
      .rejects.toThrow('RESERVATION_NOT_IN_WINDOW');
    expect(adminCancelMock).not.toHaveBeenCalled();
  });

  it('refuse une resa d un autre club', async () => {
    decor({ busy: [] });
    prismaMock.reservation.findMany.mockImplementation((async (args: any) => {
      if (args?.where?.tournamentId) return [] as any;
      return [] as any; // la lecture bornée au club ne la trouve pas
    }) as any);

    await expect(service().freeConflicts('club-demo', host, ['r-autre'], input))
      .rejects.toThrow('RESERVATION_NOT_FOUND');
  });

  it('liste vide : repose simplement, sans rien annuler', async () => {
    decor();
    await service().freeConflicts('club-demo', host, [], input);
    expect(adminCancelMock).not.toHaveBeenCalled();
    expect(prismaMock.reservation.create).toHaveBeenCalledTimes(4);
  });
});

describe('CourtBlockService.setSeriesCourtBlocks', () => {
  const EVENT_SERIES = {
    id: 'evser1', clubId: 'club-demo', name: 'Mêlée du mardi', clubSportId: 'cs-padel',
    weekday: 2, startLocal: '20:00', durationMin: 90,
    startDate: new Date('2026-03-03T00:00:00.000Z'), endDate: new Date('2026-03-17T00:00:00.000Z'),
    excludedDates: [], cancelledAt: null,
  };
  const OCCURRENCES = [
    { id: 'ev-w1', startTime: new Date('2026-03-03T19:00:00Z') }, // mardi 3 mars, 20h Paris (hiver)
    { id: 'ev-w2', startTime: new Date('2026-03-10T19:00:00Z') },
    { id: 'ev-w3', startTime: new Date('2026-03-17T19:00:00Z') },
  ];
  const seriesInput = { resourceIds: ['c1', 'c2'], fromHm: '09:00', toHm: '18:00' };

  function decorSeries() {
    prismaMock.clubEventSeries.findFirst.mockResolvedValue(EVENT_SERIES as any);
    prismaMock.clubEvent.findMany.mockResolvedValue(OCCURRENCES as any);
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', timezone: 'Europe/Paris' } as any);
    prismaMock.resource.findMany.mockResolvedValue([
      { id: 'c1', name: 'Court 1', clubId: 'club-demo', isActive: true, clubSportId: 'cs-padel' },
      { id: 'c2', name: 'Court 2', clubId: 'club-demo', isActive: true, clubSportId: 'cs-padel' },
    ] as any);
  }

  it('cree une ReservationSeries par terrain, reliee a eventSeriesId', async () => {
    decorSeries();
    const spy = jest.spyOn(ReservationService.prototype, 'adminCreateSeries')
      .mockResolvedValue({ seriesId: 'blockser-x', created: 3, skipped: [] });

    const res = await service().setSeriesCourtBlocks('club-demo', 'evser1', seriesInput);

    expect(spy).toHaveBeenCalledTimes(2); // une fois par terrain
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({
      clubId: 'club-demo', resourceId: 'c1', type: 'EVENT', title: 'Mêlée du mardi',
      weekday: 2, startLocal: '09:00', durationMin: 540,
      startDate: '2026-03-03', endDate: '2026-03-17',
      eventSeriesId: 'evser1', resolveEventId: expect.any(Function),
    }));
    expect(res.createdSeries).toHaveLength(2);
    spy.mockRestore();
  });

  it('resolveEventId apparie par date LOCALE, une semaine = une occurrence', async () => {
    decorSeries();
    let captured: ((d: Date) => string | null) | undefined;
    const spy = jest.spyOn(ReservationService.prototype, 'adminCreateSeries')
      .mockImplementation(async (params: any) => { captured = params.resolveEventId; return { seriesId: 'b1', created: 3, skipped: [] }; });

    await service().setSeriesCourtBlocks('club-demo', 'evser1', seriesInput);

    expect(captured!(new Date('2026-03-03T08:00:00Z'))).toBe('ev-w1'); // 09:00 Paris le 3 mars
    expect(captured!(new Date('2026-03-10T08:00:00Z'))).toBe('ev-w2');
    expect(captured!(new Date('2026-04-01T08:00:00Z'))).toBeNull(); // aucune occurrence cette semaine-la
    spy.mockRestore();
  });

  it('une transaction par terrain : deux appels distincts, pas un seul fusionne', async () => {
    decorSeries();
    const calls: string[] = [];
    const spy = jest.spyOn(ReservationService.prototype, 'adminCreateSeries')
      .mockImplementation(async (params: any) => { calls.push(params.resourceId); return { seriesId: 'b-' + params.resourceId, created: 3, skipped: [] }; });

    await service().setSeriesCourtBlocks('club-demo', 'evser1', seriesInput);

    expect(calls).toEqual(['c1', 'c2']);
    spy.mockRestore();
  });

  it('remonte les conflits de chaque terrain, sans en arreter un autre', async () => {
    decorSeries();
    const spy = jest.spyOn(ReservationService.prototype, 'adminCreateSeries')
      .mockImplementation(async (params: any) => params.resourceId === 'c1'
        ? { seriesId: 'b1', created: 2, skipped: [{ start: '2026-03-10T08:00:00.000Z', reason: 'SLOT_NOT_AVAILABLE' }] }
        : { seriesId: 'b2', created: 3, skipped: [] });

    const res = await service().setSeriesCourtBlocks('club-demo', 'evser1', seriesInput);

    expect(res.createdSeries.find((s) => s.resourceId === 'c1')!.skipped).toHaveLength(1);
    expect(res.createdSeries.find((s) => s.resourceId === 'c2')!.skipped).toHaveLength(0);
    spy.mockRestore();
  });

  it('leve RESOURCE_NOT_FOUND si un terrain n est pas actif du bon sport', async () => {
    decorSeries();
    prismaMock.resource.findMany.mockResolvedValue([
      { id: 'c1', name: 'Court 1', clubId: 'club-demo', isActive: true, clubSportId: 'cs-padel' },
    ] as any);
    await expect(service().setSeriesCourtBlocks('club-demo', 'evser1', seriesInput)).rejects.toThrow('RESOURCE_NOT_FOUND');
  });

  it('leve SERIES_NOT_FOUND si l animation n existe pas ou n est pas de ce club', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', timezone: 'Europe/Paris' } as any);
    prismaMock.clubEventSeries.findFirst.mockResolvedValue(null as any);
    await expect(service().setSeriesCourtBlocks('club-demo', 'evser1', seriesInput)).rejects.toThrow('SERIES_NOT_FOUND');
  });

  it('leve SERIES_CANCELLED si l animation est deja annulee', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', timezone: 'Europe/Paris' } as any);
    prismaMock.clubEventSeries.findFirst.mockResolvedValue({ ...EVENT_SERIES, cancelledAt: new Date() } as any);
    await expect(service().setSeriesCourtBlocks('club-demo', 'evser1', seriesInput)).rejects.toThrow('SERIES_CANCELLED');
  });

  it('aucun terrain : ne cree aucune serie de blocage', async () => {
    decorSeries();
    const spy = jest.spyOn(ReservationService.prototype, 'adminCreateSeries');
    const res = await service().setSeriesCourtBlocks('club-demo', 'evser1', { ...seriesInput, resourceIds: [] });
    expect(spy).not.toHaveBeenCalled();
    expect(res.createdSeries).toEqual([]);
    spy.mockRestore();
  });
});

describe('CourtBlockService.extendSeriesCourtBlocks', () => {
  const OCCURRENCES = [
    { id: 'ev-w1', startTime: new Date('2026-03-03T19:00:00Z') },
    { id: 'ev-w2', startTime: new Date('2026-03-10T19:00:00Z') },
  ];

  it('prolonge chaque serie de blocage liee, avec l appariement des nouvelles occurrences', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', timezone: 'Europe/Paris' } as any);
    prismaMock.reservationSeries.findMany.mockResolvedValue([
      { id: 'block-c1' }, { id: 'block-c2' },
    ] as any);
    prismaMock.clubEvent.findMany.mockResolvedValue(OCCURRENCES as any);
    const spy = jest.spyOn(ReservationService.prototype, 'adminExtendSeries').mockResolvedValue({ created: 1, skipped: [] });

    const res = await service().extendSeriesCourtBlocks('club-demo', 'evser1', '2026-03-17');

    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy).toHaveBeenCalledWith('block-c1', 'club-demo', '2026-03-17', expect.any(Function));
    expect(spy).toHaveBeenCalledWith('block-c2', 'club-demo', '2026-03-17', expect.any(Function));
    expect(res.extended).toHaveLength(2);
    spy.mockRestore();
  });

  it('aucune serie liee : ne fait rien, aucune erreur', async () => {
    prismaMock.club.findUnique.mockResolvedValue({ id: 'club-demo', timezone: 'Europe/Paris' } as any);
    prismaMock.reservationSeries.findMany.mockResolvedValue([] as any);
    const spy = jest.spyOn(ReservationService.prototype, 'adminExtendSeries');
    const res = await service().extendSeriesCourtBlocks('club-demo', 'evser1', '2026-03-17');
    expect(spy).not.toHaveBeenCalled();
    expect(res.extended).toEqual([]);
    spy.mockRestore();
  });
});

describe('CourtBlockService.cancelSeriesCourtBlocks', () => {
  it('cloture chaque serie de blocage liee', async () => {
    prismaMock.reservationSeries.findMany.mockResolvedValue([{ id: 'block-c1' }, { id: 'block-c2' }] as any);
    const spy = jest.spyOn(ReservationService.prototype, 'adminCancelSeries').mockResolvedValue({ cancelled: 0 });

    const res = await service().cancelSeriesCourtBlocks('club-demo', 'evser1');

    expect(spy).toHaveBeenCalledWith('block-c1', 'club-demo');
    expect(spy).toHaveBeenCalledWith('block-c2', 'club-demo');
    expect(res.cancelledSeries).toBe(2);
    spy.mockRestore();
  });

  it('aucune serie liee : ne fait rien', async () => {
    prismaMock.reservationSeries.findMany.mockResolvedValue([] as any);
    const spy = jest.spyOn(ReservationService.prototype, 'adminCancelSeries');
    const res = await service().cancelSeriesCourtBlocks('club-demo', 'evser1');
    expect(spy).not.toHaveBeenCalled();
    expect(res.cancelledSeries).toBe(0);
    spy.mockRestore();
  });
});

describe('CourtBlockService.excludeSeriesCourtBlocksPeriod', () => {
  it('propage la meme periode a chaque serie de blocage liee', async () => {
    prismaMock.reservationSeries.findMany.mockResolvedValue([{ id: 'block-c1' }, { id: 'block-c2' }] as any);
    const spy = jest.spyOn(ReservationService.prototype, 'adminAddExclusionPeriod').mockResolvedValue({ cancelled: 0 });
    const period = { start: '2026-04-14', end: '2026-04-28' };

    await service().excludeSeriesCourtBlocksPeriod('club-demo', 'evser1', period);

    expect(spy).toHaveBeenCalledWith('block-c1', 'club-demo', period);
    expect(spy).toHaveBeenCalledWith('block-c2', 'club-demo', period);
    spy.mockRestore();
  });
});
