import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { ReservationService } from '../reservation.service';

jest.mock('../availabilityCache', () => ({ invalidateClubAvailability: jest.fn() }));
jest.mock('../../infra/sse.service', () => ({
  SSEService: { getInstance: jest.fn(() => ({ broadcast: jest.fn(), broadcastClub: jest.fn() })) },
}));

const base = {
  clubId: 'club-demo', resourceId: 'res1', date: '2026-08-22',
  startTime: '17:00', endTime: '18:30', type: 'COURT' as const,
};

function harness(): ReservationService {
  const service = new ReservationService();
  prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
  prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'club-demo', club: { timezone: 'Europe/Paris' } } as any);
  prismaMock.reservation.count.mockResolvedValue(0 as any);
  (prismaMock.reservation.create as any).mockImplementation(async (a: any) => ({ id: 'r1', ...a.data }));
  prismaMock.clubMembership.findUnique.mockResolvedValue({ userId: 'u1', clubId: 'club-demo', status: 'ACTIVE' } as any);
  // La forme enrichie est une relecture : on la neutralise, les assertions portent sur l'écriture.
  jest.spyOn(service as any, 'loadClubReservation').mockImplementation(async (id: unknown) => ({ id }));
  return service;
}

const dataOf = () => (prismaMock.reservation.create as jest.Mock).mock.calls[0][0].data;

describe('adminCreateReservation — le prix et la note', () => {
  let service: ReservationService;
  beforeEach(() => { service = harness(); });

  it('un prix fourni est un prix DÉCIDÉ', async () => {
    await service.adminCreateReservation({ ...base, price: 20 });
    expect(dataOf()).toEqual(expect.objectContaining({ priceSet: true }));
    expect(Number(dataOf().totalPrice)).toBe(20);
  });

  it("sans prix, rien n'est décidé (le repli tarif continue de jouer)", async () => {
    await service.adminCreateReservation({ ...base });
    expect(dataOf()).toEqual(expect.objectContaining({ priceSet: false }));
  });

  it('offert : 0 € DÉCIDÉ, et le motif atterrit dans la note interne', async () => {
    await service.adminCreateReservation({
      ...base, free: { reason: 'Geste commercial' }, notes: 'clé au comptoir',
    });
    const data = dataOf();
    expect(data.priceSet).toBe(true);
    expect(Number(data.totalPrice)).toBe(0);
    expect(data.notes).toContain('Offert');
    expect(data.notes).toContain('Geste commercial');
    expect(data.notes).toContain('clé au comptoir');
  });

  it('la note interne seule est écrite telle quelle, sans le mot « Offert »', async () => {
    await service.adminCreateReservation({ ...base, notes: '  anniversaire  ' });
    expect(dataOf().notes).toBe('anniversaire');
  });

  it('aucune note : la colonne reste nulle', async () => {
    await service.adminCreateReservation({ ...base });
    expect(dataOf().notes).toBeNull();
  });

  it('offert ET prix en même temps est refusé', async () => {
    await expect(service.adminCreateReservation({ ...base, price: 20, free: { reason: 'x' } }))
      .rejects.toThrow('VALIDATION_ERROR');
  });

  it('offert sans motif est refusé', async () => {
    await expect(service.adminCreateReservation({ ...base, free: { reason: '   ' } }))
      .rejects.toThrow('VALIDATION_ERROR');
  });
});

describe('adminCreateReservation — les gens', () => {
  let service: ReservationService;
  beforeEach(() => { service = harness(); });

  it('chaque joueur passe par applyAddParticipant (parts, genre, côté déclaré)', async () => {
    const spy = jest.spyOn(service as any, 'applyAddParticipant').mockResolvedValue(undefined);
    prismaMock.reservation.findUnique.mockResolvedValue({ id: 'r1', resource: {} } as any);
    await service.adminCreateReservation({ ...base, memberUserId: 'u1', playerUserIds: ['u2', 'u3'] });
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls.map((c) => c[1])).toEqual(['u2', 'u3']);
  });

  it('le titulaire n’est jamais rajouté en doublon comme partenaire', async () => {
    const spy = jest.spyOn(service as any, 'applyAddParticipant').mockResolvedValue(undefined);
    prismaMock.reservation.findUnique.mockResolvedValue({ id: 'r1', resource: {} } as any);
    await service.adminCreateReservation({ ...base, memberUserId: 'u1', playerUserIds: ['u1', 'u2', 'u2'] });
    expect(spy.mock.calls.map((c) => c[1])).toEqual(['u2']);
  });

  it('notify: false n’envoie rien du tout', async () => {
    jest.spyOn(service as any, 'applyAddParticipant').mockResolvedValue(undefined);
    const notify = jest.spyOn(service as any, 'notifyPlayersAdded').mockResolvedValue(undefined);
    prismaMock.reservation.findUnique.mockResolvedValue({ id: 'r1', resource: {} } as any);
    await service.adminCreateReservation({ ...base, memberUserId: 'u1', playerUserIds: ['u2'], notify: false });
    expect(notify).not.toHaveBeenCalled();
  });

  it('par défaut : un avis par joueur, titulaire compris, une seule fois chacun', async () => {
    jest.spyOn(service as any, 'applyAddParticipant').mockResolvedValue(undefined);
    const notify = jest.spyOn(service as any, 'notifyPlayersAdded').mockResolvedValue(undefined);
    prismaMock.reservation.findUnique.mockResolvedValue({ id: 'r1', resource: {} } as any);
    await service.adminCreateReservation({ ...base, memberUserId: 'u1', playerUserIds: ['u2', 'u1'] });
    expect(notify).toHaveBeenCalledWith('r1', ['u1', 'u2']);
  });

  it('sans personne à prévenir, on n’envoie rien', async () => {
    const notify = jest.spyOn(service as any, 'notifyPlayersAdded').mockResolvedValue(undefined);
    await service.adminCreateReservation({ ...base });
    expect(notify).not.toHaveBeenCalled();
  });

  it('un joueur refusé (complet, genre) est RENDU, la résa reste créée et il n’est pas prévenu', async () => {
    jest.spyOn(service as any, 'applyAddParticipant')
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('GENDER_TEAM_FULL'));
    const notify = jest.spyOn(service as any, 'notifyPlayersAdded').mockResolvedValue(undefined);
    prismaMock.reservation.findUnique.mockResolvedValue({ id: 'r1', resource: {} } as any);

    const out = await service.adminCreateReservation({ ...base, memberUserId: 'u1', playerUserIds: ['u2', 'u3'] });

    expect(out.id).toBe('r1');
    expect(out.rejectedPlayers).toEqual([{ userId: 'u3', reason: 'GENDER_TEAM_FULL' }]);
    expect(notify).toHaveBeenCalledWith('r1', ['u1', 'u2']);
  });

  it('rend la forme enrichie (dueAmount) et non la ligne brute', async () => {
    (service as any).loadClubReservation.mockResolvedValue({ id: 'r1', dueAmount: '20.00' });
    const out = await service.adminCreateReservation({ ...base, price: 20 });
    expect((out as { dueAmount?: string }).dueAmount).toBe('20.00');
  });
});
