import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { TournamentService } from '../tournament.service';
import { agendaCardStateHash } from '../../cards/agendaCardState';

const service = new TournamentService();

const row = {
  id: 't1', clubId: 'c1', clubSportId: 'cs1', name: 'Open de printemps',
  category: 'P100', gender: 'MIXED', openToWomen: true, description: null, contactInfo: null,
  startTime: new Date('2026-09-12T07:00:00.000Z'), endTime: new Date('2026-09-12T17:00:00.000Z'),
  registrationDeadline: new Date('2026-09-10T21:59:00.000Z'),
  maxTeams: 16, entryFee: null, requirePrepayment: false, status: 'PUBLISHED',
  createdAt: new Date('2026-08-01T00:00:00.000Z'), updatedAt: new Date('2026-08-01T00:00:00.000Z'),
  club: { slug: 'demo', name: 'Padel Arena', timezone: 'Europe/Paris', accentColor: '#096aca' },
  clubSport: { sport: { key: 'padel', name: 'Padel' } },
  referee: null,
};

describe('TournamentService.getById — cardVersion', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.tournament.findUnique.mockResolvedValue(row as never);
    (prismaMock.tournamentRegistration.groupBy as jest.Mock).mockResolvedValue([
      { tournamentId: 't1', status: 'CONFIRMED', _count: { _all: 12 } },
    ] as any);
  });

  it("expose un cardVersion égal au hash de l'état visuel", async () => {
    const dto = await service.getById('t1');
    expect(dto.cardVersion).toBe(agendaCardStateHash({
      name: 'Open de printemps',
      startTime: row.startTime.toISOString(),
      endTime: row.endTime.toISOString(),
      registrationDeadline: row.registrationDeadline.toISOString(),
      confirmedCount: 12,
      capacity: 16,
      chips: ['P100', 'Mixte'],
      cancelled: false,
      accentColor: '#096aca',
    }));
  });

  it('une inscription de plus change le cardVersion', async () => {
    const before = (await service.getById('t1')).cardVersion;
    (prismaMock.tournamentRegistration.groupBy as jest.Mock).mockResolvedValue([
      { tournamentId: 't1', status: 'CONFIRMED', _count: { _all: 13 } },
    ] as any);
    expect((await service.getById('t1')).cardVersion).not.toBe(before);
  });

  it('un tournoi annulé a un cardVersion distinct', async () => {
    const before = (await service.getById('t1')).cardVersion;
    prismaMock.tournament.findUnique.mockResolvedValue({ ...row, status: 'CANCELLED' } as never);
    expect((await service.getById('t1')).cardVersion).not.toBe(before);
  });
});
