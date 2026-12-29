import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';
import { dispatch } from '../../services/notification/dispatcher';
import { notifyTournamentConvocations, notifyTournamentUpcomingReminder } from '../notifications';
import { NO_MAIL_DOMAIN } from '../noMail';

jest.mock('../../services/notification/dispatcher', () => ({ dispatch: jest.fn().mockResolvedValue(undefined) }));
const dispatchMock = dispatch as jest.Mock;

const club = { id: 'c1', name: 'Club Test', slug: 'club-test', logoUrl: null, logoWideUrl: null, accentColor: '#112233',
  timezone: 'Europe/Paris', address: '1 rue du Test', city: 'Ville', contactPhone: null, contactEmail: null, legalPhone: null, legalEmail: null };
const captain = { id: 'cap', email: 'cap@example.com', firstName: 'Alice', lastName: 'Test' };
const partner = { id: 'par', email: `x@${NO_MAIL_DOMAIN}`, firstName: 'Bob', lastName: 'Sansmail' };
const at = new Date('2026-12-23T17:30:00Z');
const tournament = { id: 't1', name: 'P100 Test', refereeUserId: 'ref', registrationDeadline: new Date('2026-12-20T00:00:00Z'), contactInfo: 'Accueil', club };
const referee = { status: 'ACTIVE', isReferee: true, refereeContactPolicy: 'ALWAYS', refereeContactMessaging: true,
  refereeContactPhone: '0600000000', refereeContactEmail: null, user: { firstName: 'Jo', lastName: 'Arbitre' } };

beforeEach(() => {
  dispatchMock.mockClear();
  prismaMock.tournamentRegistration.findMany.mockResolvedValue([
    { id: 'r1', convocationAt: new Date('2026-12-23T20:00:00Z'), convocationSentFor: at, captain, partner, tournament },
  ] as any);
  prismaMock.clubMembership.findUnique.mockResolvedValue(referee as any);
});

it('annonce l’heure envoyée (jamais le brouillon), à l’heure du club, aux deux joueurs', async () => {
  await notifyTournamentConvocations([{ id: 'r1', changed: false }]);
  expect(dispatchMock.mock.calls.map(([a]) => a.userId)).toEqual(['cap', 'par']);
  const { email, title } = dispatchMock.mock.calls[0][0];
  expect(title).toBe('Convocation : 18h30');
  for (const s of ['18h30', 'mercredi 23 décembre 2026', '1 rue du Test, Ville', 'Jo Arbitre · 0600000000', '10 minutes']) {
    expect(email.text).toContain(s);
  }
  expect(email.text).not.toContain('21h00');
});

it('prévient du coéquipier sans mail — et seulement son coéquipier', async () => {
  await notifyTournamentConvocations([{ id: 'r1', changed: false }]);
  expect(dispatchMock.mock.calls[0][0].email.text).toContain("Bob Sansmail n'a pas d'adresse mail");
  expect(dispatchMock.mock.calls[1][0].email.text).not.toContain("n'a pas d'adresse mail");
});

it('une heure modifiée s’annonce « Nouvel horaire »', async () => {
  await notifyTournamentConvocations([{ id: 'r1', changed: true }]);
  expect(dispatchMock.mock.calls[0][0].email.subject).toBe('Nouvel horaire : P100 Test, 18h30');
});

it('un juge-arbitre qui refuse le contact ne voit pas son numéro diffusé', async () => {
  prismaMock.clubMembership.findUnique.mockResolvedValue({ ...referee, refereeContactPolicy: 'NEVER' } as any);
  await notifyTournamentConvocations([{ id: 'r1', changed: false }]);
  expect(dispatchMock.mock.calls[0][0].email.text).not.toContain('0600000000');
  expect(dispatchMock.mock.calls[0][0].email.text).toContain('Accueil');
});

describe('rappel d’une paire convoquée', () => {
  beforeEach(() => { jest.useFakeTimers({ now: new Date('2026-12-23T12:00:00Z'), doNotFake: ['nextTick', 'setImmediate'] }); });
  afterEach(() => { jest.useRealTimers(); });
  const remind = async (sentFor: Date) => {
    prismaMock.tournament.findUnique.mockResolvedValue({
      ...tournament, status: 'PUBLISHED', startTime: new Date('2026-12-23T14:00:00Z'), endTime: null,
      registrations: [{ id: 'r1', captain, partner, convocationSentFor: sentFor }],
    } as any);
    await notifyTournamentUpcomingReminder('t1', 'H-2');
  };
  it('donne SON heure, pas celle du tournoi', async () => {
    await remind(at);
    const { title, body } = dispatchMock.mock.calls[0][0];
    expect(title).toBe("C'est aujourd'hui");
    expect(body).toContain('18h30');
    expect(body).not.toContain('15h00');
  });
  it('se tait si elle ne joue que plus tard dans le week-end', async () => {
    await remind(new Date('2026-12-26T09:00:00Z'));
    expect(dispatchMock).not.toHaveBeenCalled();
  });
});
