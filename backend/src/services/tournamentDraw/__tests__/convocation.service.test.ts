import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { ConvocationService } from '../convocation.service';
import { notifyTournamentConvocations } from '../../../email/notifications';

jest.mock('../../../email/notifications', () => ({ notifyTournamentConvocations: jest.fn().mockResolvedValue(undefined) }));
const notifyMock = notifyTournamentConvocations as jest.Mock;

const svc = new ConvocationService();
const at = new Date('2099-12-23T17:00:00Z');
const later = new Date('2099-12-23T18:00:00Z');
const person = (firstName: string, email = `${firstName}@example.com`) => ({ firstName, lastName: 'Test', email });
const reg = (id: string, over: Record<string, unknown> = {}) => ({
  id, convocationAt: at, convocationSentFor: null, captain: person('Cap'), partner: person('Par'), ...over,
});
const mockTournament = (over: Record<string, unknown> = {}) => prismaMock.tournament.findFirst.mockResolvedValue({
  id: 't1', status: 'PUBLISHED', drawStatus: 'COMPOSING', scoreFormat: 'D2', startTime: at, clubSportId: 'cs1',
  club: { timezone: 'Europe/Paris' }, ...over,
} as any);

beforeEach(() => {
  notifyMock.mockClear();
  mockTournament();
  prismaMock.reservation.findMany.mockResolvedValue([]);
  prismaMock.resource.count.mockResolvedValue(4);
  prismaMock.tournamentMatch.findMany.mockResolvedValue([]);
  (prismaMock.$transaction as jest.Mock).mockImplementation((fn: any) => fn(prismaMock));
});

describe('ConvocationService', () => {
  it('ne prévient que les paires dont l’heure est nouvelle ou a changé', async () => {
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([
      reg('neuve'), reg('changee', { convocationAt: later, convocationSentFor: at }),
      reg('prevenue', { convocationSentFor: at }), reg('sans-heure', { convocationAt: null }),
    ] as any);
    const out = await svc.send('c1', 't1', 'actor');
    expect(out.sent).toBe(2);
    expect(notifyMock).toHaveBeenCalledWith([{ id: 'neuve', changed: false }, { id: 'changee', changed: true }]);
    expect(prismaMock.tournamentRegistration.update).toHaveBeenCalledTimes(2);
    expect(prismaMock.tournamentRegistration.update).toHaveBeenCalledWith({ where: { id: 'changee' }, data: { convocationSentFor: later } });
  });

  it('refuse une heure passée sans rien envoyer', async () => {
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([reg('r', { convocationAt: new Date('2020-01-01') })] as any);
    await expect(svc.send('c1', 't1', 'a')).rejects.toThrow('CONVOCATION_PAST');
    expect(notifyMock).not.toHaveBeenCalled();
    expect(prismaMock.tournamentRegistration.update).not.toHaveBeenCalled();
  });

  it('refuse quand tout le monde est déjà prévenu', async () => {
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([reg('r', { convocationSentFor: at })] as any);
    await expect(svc.send('c1', 't1', 'a')).rejects.toThrow('CONVOCATION_NOTHING_TO_SEND');
  });

  it.each([
    [{ status: 'DRAFT' }, 'TOURNAMENT_NOT_OPEN'],
    [{ status: 'CANCELLED' }, 'TOURNAMENT_CANCELLED'],
    [{ drawStatus: 'COMPLETED' }, 'CONVOCATION_CLOSED'],
  ])('état %p → %s', async (over, code) => {
    mockTournament(over);
    await expect(svc.send('c1', 't1', 'a')).rejects.toThrow(code);
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it('un tournoi d’un autre club est introuvable', async () => {
    prismaMock.tournament.findFirst.mockResolvedValue(null);
    await expect(svc.getView('autre', 't1')).rejects.toThrow('TOURNAMENT_NOT_FOUND');
    await expect(svc.setTime('autre', 't1', 'r', '2099-12-23T18:00')).rejects.toThrow('TOURNAMENT_NOT_FOUND');
  });

  it('proposer pose les heures et ne prévient personne', async () => {
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([reg('r1')] as any);
    await svc.plan('c1', 't1', { start: '2099-12-23T18:00', matchMinutes: 45, courts: 2 });
    expect(prismaMock.tournamentRegistration.update).toHaveBeenCalledWith({ where: { id: 'r1' }, data: { convocationAt: at } });
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it.each([{ matchMinutes: 0 }, { matchMinutes: '45' }, { courts: 0 }, { courts: 1.5 }, { start: 'demain' }])('proposer refuse %p', async (bad) => {
    await expect(svc.plan('c1', 't1', { start: '2099-12-23T18:00', matchMinutes: 45, courts: 2, ...bad })).rejects.toThrow('VALIDATION_ERROR');
  });

  it('la vue nomme les joueurs sans vraie adresse mail', async () => {
    prismaMock.tournamentRegistration.findMany.mockResolvedValue([
      reg('r1', { partner: person('Sans', 'sans@nomail.palova.invalid') }), reg('r2', { partner: person('Vide', '') }),
    ] as any);
    const v = await svc.getView('c1', 't1');
    expect(v.rows[1].unreachable).toEqual(['Vide Test']);
    expect(v.rows[0].at).toBe('2099-12-23T18:00');
    expect(v.defaults).toEqual({ start: '2099-12-23T18:00', matchMinutes: 45, courts: 4 });
  });
});
