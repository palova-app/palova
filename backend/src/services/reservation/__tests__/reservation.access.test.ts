import '../../../__mocks__/redis';
import { prismaMock } from '../../../__mocks__/prisma';
import { redisMock } from '../../../__mocks__/redis';

jest.mock('../availabilityCache', () => ({ invalidateClubAvailability: jest.fn() }));
jest.mock('../../infra/sse.service', () => ({ SSEService: { getInstance: jest.fn(() => ({ broadcast: jest.fn(), broadcastClub: jest.fn() })) } }));
jest.mock('../../../observability/reportError', () => ({ reportError: jest.fn() }));
jest.mock('../../access/accessControl.service', () => ({ accessControl: { changed: jest.fn() } }));
import { accessControl } from '../../access/accessControl.service';
import { ReservationService } from '../reservation.service';

/* Les quatre gestes qui changent ce que la porte doit ouvrir préviennent le code de porte. */
const changed = accessControl.changed as jest.Mock;
const start = new Date(Date.now() + 3_600_000); const end = new Date(Date.now() + 7_200_000);
const resa = (status: string) => ({
  id: 'r1', resourceId: 'court-1', userId: 'u1', status, createdAt: new Date(), startTime: start, endTime: end, totalPrice: 25,
  resource: { clubId: 'c1', club: { cancellationCutoffHours: 0, refundOnCancelWithinCutoff: false } },
});
let service: ReservationService;

beforeEach(() => {
  changed.mockClear();
  service = new ReservationService();
  redisMock.del.mockResolvedValue(1);
  prismaMock.$transaction.mockImplementation((async (cb: any) => cb(prismaMock)) as never);
  prismaMock.reservation.update.mockResolvedValue({ ...resa('CONFIRMED') } as never);
  prismaMock.reservation.count.mockResolvedValue(0 as never);
  prismaMock.resource.findUnique.mockResolvedValue({ clubId: 'c1', club: { timezone: 'Europe/Paris' } } as never);
});

it('confirmée par le joueur', async () => {
  prismaMock.reservation.findUnique.mockResolvedValue(resa('PENDING') as never);
  (prismaMock.$queryRaw as jest.Mock)
    .mockResolvedValueOnce([{ id: 'r1', status: 'PENDING', resource_id: 'court-1', start_time: start, end_time: end }])
    .mockResolvedValueOnce([{ count: 0n }]);
  prismaMock.memberPackage.findUnique.mockResolvedValue({ id: 'p1', clubId: 'c1', userId: 'u1', kind: 'ENTRIES' } as never);
  prismaMock.memberPackage.updateMany.mockResolvedValue({ count: 1 } as never);
  prismaMock.clubCounter.upsert.mockResolvedValue({ value: 1 } as never);
  prismaMock.payment.create.mockResolvedValue({ id: 'pay-1' } as never);
  await service.confirmReservation('r1', 'u1', { paymentSource: { packageId: 'p1' } });
  expect(changed).toHaveBeenCalledWith('r1', { confirmed: true });
});

it.each([[undefined, false], [false, true]])('créée par le club (prévenir : %s)', async (notify, silent) => {
  (prismaMock.reservation.create as any).mockImplementation(async (a: any) => ({ id: 'r1', ...a.data }));
  jest.spyOn(service as any, 'loadClubReservation').mockResolvedValue({ id: 'r1' });
  await service.adminCreateReservation({ clubId: 'c1', resourceId: 'court-1', date: '2027-08-22', startTime: '17:00', endTime: '18:30', type: 'COURT', notify });
  expect(changed).toHaveBeenCalledWith('r1', { confirmed: true, silent });
});

it('déplacée par le club', async () => {
  prismaMock.reservation.findUnique.mockResolvedValue(resa('CONFIRMED') as never);
  await service.adminRescheduleReservation({ clubId: 'c1', reservationId: 'r1', resourceId: 'court-2', date: '2027-08-22', startTime: '17:00', endTime: '18:30' });
  expect(changed).toHaveBeenCalledWith('r1');
});

it.each([['CONFIRMED', 1], ['PENDING', 0]])('annulée depuis %s', async (status, times) => {
  prismaMock.reservation.findUnique.mockResolvedValue(resa(status) as never);
  await service.cancelReservation('r1', 'u1');
  expect(changed).toHaveBeenCalledTimes(times);
});
