import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { ReservationService } from '../reservation.service';

jest.mock('../availabilityCache', () => ({ invalidateClubAvailability: jest.fn() }));
jest.mock('../../infra/sse.service', () => ({
  SSEService: { getInstance: jest.fn(() => ({ broadcast: jest.fn(), broadcastClub: jest.fn() })) },
}));

const base = {
  clubId: 'club-demo', resourceIds: ['c1'], date: '2026-08-22',
  startTime: '17:00', endTime: '18:30', type: 'COURT' as const,
  memberUserId: 'u-holder', notify: false,
};

function harness(): ReservationService {
  const service = new ReservationService();
  prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
  prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'club-demo', club: { timezone: 'Europe/Paris' } } as any);
  prismaMock.resource.findMany.mockResolvedValue([{ id: 'c1', clubId: 'club-demo', club: { timezone: 'Europe/Paris' } }] as any);
  prismaMock.clubMembership.findUnique.mockResolvedValue({ userId: 'u-holder', clubId: 'club-demo' } as any);
  prismaMock.reservation.count.mockResolvedValue(0 as any);
  prismaMock.reservation.findMany.mockResolvedValue([] as any);
  (prismaMock.reservation.create as any).mockImplementation(async (a: any) => ({ id: 'r1', ...a.data }));
  jest.spyOn(service as any, 'loadClubReservation').mockImplementation(async (id: unknown) => ({ id }));
  return service;
}

describe('adminCreateReservation — ouvrir les places à la création', () => {
  let service: ReservationService;
  let open: jest.SpyInstance;
  beforeEach(() => {
    service = harness();
    open = jest.spyOn(service, 'setReservationVisibility').mockResolvedValue({} as never);
  });
  afterEach(() => jest.restoreAllMocks());

  // ⚠️ Point de passage UNIQUE : écrire `visibility` en direct contournerait la garde de genre
  // (`assertRosterGender`) et le refige des parts.
  it('ouvre par setReservationVisibility, jamais par une écriture directe', async () => {
    await service.adminCreateReservations({
      ...base,
      openMatch: { targetLevelMin: 3, targetLevelMax: 5, matchGender: 'MIXED', competitive: true },
    });
    expect(open).toHaveBeenCalledWith('r1', 'u-holder', {
      visibility: 'PUBLIC', targetLevelMin: 3, targetLevelMax: 5, matchGender: 'MIXED', competitive: true,
    });
    // Aucune des créations ne pose `visibility` elle-même.
    const data = (prismaMock.reservation.create as jest.Mock).mock.calls[0][0].data;
    expect(data.visibility).toBeUndefined();
  });

  it('ne touche à rien quand on ne demande pas d ouverture', async () => {
    await service.adminCreateReservations(base);
    expect(open).not.toHaveBeenCalled();
  });

  // ⚠️ L'ouverture vient APRÈS les joueurs : le genre se valide sur le roster COMPLET, et les
  // parts se refigent sur lui. Inversé, un mixte valide serait refusé et les parts fausses.
  it('ouvre APRÈS avoir posé les joueurs', async () => {
    const order: string[] = [];
    // applyAddParticipant n'est appelée que si la relecture enrichie a rendu quelque chose.
    prismaMock.reservation.findUnique.mockResolvedValue({ id: 'r1', resource: {} } as any);
    jest.spyOn(service as any, 'applyAddParticipant').mockImplementation(async () => { order.push('joueur'); });
    open.mockImplementation(async () => { order.push('ouverture'); return {} as never; });
    await service.adminCreateReservations({
      ...base, playerUserIds: ['u-2', 'u-3'],
      openMatch: { matchGender: 'MIXED' },
    });
    expect(order).toEqual(['joueur', 'joueur', 'ouverture']);
  });

  // ⚠️ Même règle que l'encaissement : un refus d'ouverture ne défait pas une réservation qui
  // existe. Mais il est RENDU, jamais tu — le comptoir a le joueur en face de lui.
  it('un refus d ouverture est RENDU, la réservation reste créée', async () => {
    open.mockRejectedValue(new Error('RESERVATION_IN_PAST'));
    const res = await service.adminCreateReservations({ ...base, openMatch: {} });
    expect(res.created).toHaveLength(1);
    expect(res.created[0].openMatchError).toBe('RESERVATION_IN_PAST');
  });

  it('sans refus, le compte rendu ne porte aucune erreur', async () => {
    const res = await service.adminCreateReservations({ ...base, openMatch: {} });
    expect(res.created[0].openMatchError).toBeNull();
  });

  // ⚠️ Sans titulaire, il n'y a ni organisateur ni clé de répartition : on refuse AVANT
  // d'écrire, plutôt que de créer un créneau puis d'annoncer que l'ouverture a échoué.
  it('refuse d ouvrir sans titulaire, sans rien créer', async () => {
    await expect(service.adminCreateReservations({
      ...base, memberUserId: undefined, openMatch: {},
    })).rejects.toThrow('OPEN_MATCH_NEEDS_HOLDER');
    expect(prismaMock.reservation.create).not.toHaveBeenCalled();
  });

  it('refuse d ouvrir sur plusieurs terrains, sans rien créer', async () => {
    await expect(service.adminCreateReservations({
      ...base, resourceIds: ['c1', 'c2'], memberUserId: undefined, openMatch: {},
    })).rejects.toThrow('OPEN_MATCH_NEEDS_HOLDER');
    expect(prismaMock.reservation.create).not.toHaveBeenCalled();
  });
});
