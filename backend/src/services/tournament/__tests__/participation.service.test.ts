import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';

const declined = jest.fn().mockResolvedValue(undefined);
jest.mock('../../../email/notifications', () => ({ notifyParticipationDeclined: (...a: unknown[]) => declined(...a) }));

import { ParticipationService } from '../participation.service';

const svc = new ParticipationService();
const mockReg = (over: object = {}) => prismaMock.tournamentRegistration.findFirst.mockResolvedValue({
  id: 'r1', tournament: { status: 'PUBLISHED', startTime: new Date(Date.now() + 86_400_000), drawStatus: 'NONE', ...over },
} as any);

beforeEach(() => {
  declined.mockClear();
  prismaMock.tournamentRegistration.updateMany.mockResolvedValue({ count: 1 });
});

it('absence : prévient le juge-arbitre, sans toucher au statut de l’inscription', async () => {
  mockReg();
  await expect(svc.answer('t1', 'u1', 'DECLINED')).resolves.toEqual({ answer: 'DECLINED' });
  expect(declined).toHaveBeenCalledWith('r1');
  expect(Object.keys((prismaMock.tournamentRegistration.updateMany.mock.calls[0][0] as any).data)).toEqual(['participationAnswer', 'participationAnsweredAt']);
});

it('la même réponse donnée deux fois ne prévient qu’une fois', async () => {
  mockReg();
  prismaMock.tournamentRegistration.updateMany.mockResolvedValue({ count: 0 });
  await svc.answer('t1', 'u1', 'DECLINED');
  expect(declined).not.toHaveBeenCalled();
});

it('présence : ne dérange personne', async () => {
  mockReg();
  await svc.answer('t1', 'u1', 'CONFIRMED');
  expect(declined).not.toHaveBeenCalled();
});

it.each([
  [{ startTime: new Date('2020-01-01') }], [{ drawStatus: 'RUNNING' }], [{ status: 'CANCELLED' }],
])('fermé : %p', async (over) => {
  mockReg(over);
  await expect(svc.answer('t1', 'u1', 'CONFIRMED')).rejects.toThrow('PARTICIPATION_CLOSED');
});

it('refuse une réponse inconnue et un non-inscrit', async () => {
  await expect(svc.answer('t1', 'u1', 'PEUT-ETRE')).rejects.toThrow('VALIDATION_ERROR');
  prismaMock.tournamentRegistration.findFirst.mockResolvedValue(null);
  await expect(svc.answer('t1', 'u1', 'CONFIRMED')).rejects.toThrow('NOT_REGISTERED');
});
