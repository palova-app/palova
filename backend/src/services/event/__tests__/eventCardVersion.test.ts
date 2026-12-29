import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { EventService } from '../event.service';
import { agendaCardStateHash, KIND_CARD_LABEL } from '../../cards/agendaCardState';

const service = new EventService();

const row = {
  id: 'e1', clubId: 'c1', name: 'Mêlée du vendredi', kind: 'MELEE', description: null,
  startTime: new Date('2026-09-05T17:00:00.000Z'), endTime: new Date('2026-09-05T20:00:00.000Z'),
  registrationDeadline: new Date('2026-09-05T12:00:00.000Z'),
  capacity: 12, price: null, requirePrepayment: false, memberOnly: true, status: 'PUBLISHED',
  groupChatEnabled: true, createdAt: new Date('2026-08-01T00:00:00.000Z'), updatedAt: new Date('2026-08-01T00:00:00.000Z'),
  clubSportId: 'cs1', seriesId: null, organizerUserId: null,
  club: { slug: 'demo', name: 'Padel Arena', timezone: 'Europe/Paris', accentColor: '#096aca' },
  clubSport: { sport: { key: 'padel', name: 'Padel' } },
  organizer: null,
};

describe('EventService.getById — cardVersion', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.clubEvent.findUnique.mockResolvedValue(row as never);
    (prismaMock.eventRegistration.groupBy as jest.Mock).mockResolvedValue([
      { eventId: 'e1', status: 'CONFIRMED', _count: { _all: 8 } },
    ] as any);
  });

  it("expose un cardVersion égal au hash de l'état visuel", async () => {
    const dto = await service.getById('e1');
    expect(dto.cardVersion).toBe(agendaCardStateHash({
      name: 'Mêlée du vendredi',
      startTime: row.startTime.toISOString(),
      endTime: row.endTime.toISOString(),
      registrationDeadline: row.registrationDeadline.toISOString(),
      confirmedCount: 8,
      capacity: 12,
      chips: [KIND_CARD_LABEL.MELEE],
      cancelled: false,
      accentColor: '#096aca',
    }));
  });

  it('un event annulé a un cardVersion distinct', async () => {
    const before = (await service.getById('e1')).cardVersion;
    prismaMock.clubEvent.findUnique.mockResolvedValue({ ...row, status: 'CANCELLED' } as never);
    expect((await service.getById('e1')).cardVersion).not.toBe(before);
  });

  it("n'expose toujours pas organizerUserId (le champ reste retiré du spread)", async () => {
    const dto = await service.getById('e1');
    expect(dto).not.toHaveProperty('organizerUserId');
  });
});
