import { prismaMock } from '../../__mocks__/prisma';
jest.mock('../../services/notification/dispatcher', () => ({ dispatch: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../services/club/emailTemplate.service', () => ({ emailTemplates: { getOverride: jest.fn().mockResolvedValue(null) } }));
import { dispatch } from '../../services/notification/dispatcher';
import { notifyAccessCode } from '../notifications/access';

const from = new Date('2026-07-01T09:45:00Z'); const to = new Date('2026-07-01T11:40:00Z');
const marie = { id: 'u1', firstName: 'Marie', email: 'marie@test.fr' };
const resa = {
  id: 'r1', status: 'CONFIRMED', visibility: 'PRIVATE', startTime: new Date('2026-07-01T10:00:00Z'), endTime: new Date('2026-07-01T11:30:00Z'),
  user: marie, participants: [{ user: marie }, { user: { id: 'u2', firstName: 'Paul', email: 'paul@test.fr' } }],
  resource: { name: 'Terrain 1', clubSport: null, club: { id: 'c1', name: 'Club', slug: 'club', timezone: 'Europe/Paris', accentColor: '#5e93da' } },
};

describe('notifyAccessCode', () => {
  beforeEach(() => jest.clearAllMocks());

  it('un email par joueur, avec le code et ses heures ; la cloche ne le montre pas', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue(resa as never);
    await notifyAccessCode('r1', '4821', { from, to });
    const calls = (dispatch as jest.Mock).mock.calls.map(([c]) => c);
    expect(calls.map((c) => c.userId)).toEqual(['u1', 'u2']);
    expect(calls[0].email.text).toContain('4821');
    expect(calls[0].email.html).toContain('de 11h45 à 13h40');
    for (const c of calls) expect(`${c.title}${c.body}${c.email.subject}`).not.toContain('4821');
  });
  it('n\'écrit pas aux places tenues sans paiement, ni pour une réservation annulée', async () => {
    prismaMock.reservation.findUnique.mockResolvedValue({ ...resa, status: 'CANCELLED' } as never);
    await notifyAccessCode('r1', '4821', null);
    expect(dispatch).not.toHaveBeenCalled();
    expect(prismaMock.reservation.findUnique.mock.calls[0][0]!.include!.participants).toMatchObject({ where: { paymentStatus: { not: 'DUE' } } });
  });
});
