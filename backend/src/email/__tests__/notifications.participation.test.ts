import '../../__mocks__/prisma';
import { prismaMock } from '../../__mocks__/prisma';

const dispatchMock = jest.fn();
jest.mock('../../services/notification/dispatcher', () => ({ dispatch: (...a: unknown[]) => dispatchMock(...a) }));

import { notifyParticipationDeclined, notifyParticipationRequest, notifyTournamentMoved, notifyTournamentRegistration } from '../notifications';
import { buildIcs, clubPlace } from '../agendaLinks';

const DAY = 86_400_000;
const user = (id: string, firstName: string) => ({ id, email: `${id}@x.fr`, firstName, lastName: 'Test' });
const reg = (over: object = {}, t: object = {}) => ({
  id: 'r1', tournamentId: 't1', status: 'CONFIRMED', createdAt: new Date(Date.now() - 30 * DAY), convocationSentFor: null,
  captain: user('u1', 'Alice'), partner: user('u2', 'Bob'),
  tournament: {
    id: 't1', name: 'Open d’hiver', clubId: 'c1', startTime: new Date(Date.now() + 3 * DAY), endTime: null,
    registrationDeadline: new Date(Date.now() - DAY), refereeUserId: null, contactInfo: null,
    club: { id: 'c1', name: 'Padel Arena', slug: 'arena', logoUrl: null, accentColor: null, timezone: 'Europe/Paris', address: '1 rue du Padel', city: 'Paris' },
    ...t,
  },
  ...over,
}) as any;
const sent = () => dispatchMock.mock.calls.map(([c]) => c);

beforeEach(() => { dispatchMock.mockReset(); });

it('question : ne vise que les paires confirmées sans réponse, et les deux joueurs', async () => {
  prismaMock.tournamentRegistration.findMany.mockResolvedValue([reg()]);
  await notifyParticipationRequest('t1', 'J-6');
  expect((prismaMock.tournamentRegistration.findMany.mock.calls[0][0] as any).where)
    .toMatchObject({ status: 'CONFIRMED', participationAnswer: null });
  expect(sent().map((c) => c.userId)).toEqual(['u1', 'u2']);
  expect(sent()[0].email.subject).toBe('Open d’hiver : vous venez toujours ?');
});

it('J-3 : relance les paires déjà interrogées, pas celles inscrites depuis', async () => {
  prismaMock.tournamentRegistration.findMany.mockResolvedValue([reg(), reg({ createdAt: new Date() })]);
  await notifyParticipationRequest('t1', 'J-3');
  expect(sent()[0].email.subject).toContain('il nous manque votre réponse');
  expect(sent()[2].email.subject).toContain('vous venez toujours ?');
});

it('absence : au juge-arbitre s’il y en a un', async () => {
  prismaMock.tournamentRegistration.findUnique.mockResolvedValue(reg({}, { refereeUserId: 'ja' }));
  prismaMock.user.findUnique.mockResolvedValue(user('ja', 'Jules') as any);
  await notifyParticipationDeclined('r1');
  expect(sent()).toHaveLength(1);
  expect(sent()[0]).toMatchObject({ userId: 'ja', forceEmail: true, url: expect.stringContaining('/me/refereeing/t1') });
});

it('remplacement : le nouveau reçoit l’inscription, son coéquipier le changement', async () => {
  prismaMock.tournamentRegistration.findUnique.mockResolvedValue(reg());
  prismaMock.tournamentRegistration.count.mockResolvedValue(1);
  prismaMock.clubMember.findMany.mockResolvedValue([]);
  await notifyTournamentRegistration('r1', { newUserId: 'u2', removedName: 'Paul Parti' });
  expect(sent().map((c) => [c.userId, c.type])).toEqual([['u2', 'registration.confirmed'], ['u1', 'registration.partner_changed']]);
  expect(sent()[1].email.html).toContain('Paul Parti');
  expect(sent()[1].email.html).toContain('calendar.google.com');
  expect(sent()[1].email.text).toContain('agenda.ics');
});

it('tournoi déplacé : inscrits et liste d’attente, avec les deux dates', async () => {
  prismaMock.tournamentRegistration.findMany.mockResolvedValue([
    reg({}, { startTime: new Date('2099-01-05T17:00:00Z') }),
    reg({ id: 'r2', status: 'WAITLISTED', captain: user('u3', 'Carl'), partner: user('u4', 'Dan') }, { startTime: new Date('2099-01-05T17:00:00Z') }),
  ]);
  await notifyTournamentMoved('t1', new Date('2099-01-05T18:00:00Z'));
  expect(sent().map((c) => c.userId)).toEqual(['u1', 'u2', 'u3', 'u4']);
  const [inscrit, , attente] = sent().map((c) => c.email.text);
  expect(inscrit).toContain('18h00');
  expect(inscrit).toContain('et non plus le lundi 5 janvier 2099 à 19h00');
  expect(inscrit).toContain("n'est plus valable");
  expect(inscrit).toContain('agenda.ics');
  expect(attente).toContain("liste d'attente");
  expect(attente).not.toContain('agenda.ics');
});

it('changement fait par le capitaine : lui ne reçoit rien', async () => {
  prismaMock.tournamentRegistration.findUnique.mockResolvedValue(reg());
  prismaMock.tournamentRegistration.count.mockResolvedValue(1);
  prismaMock.clubMember.findMany.mockResolvedValue([]);
  await notifyTournamentRegistration('r1', { newUserId: 'u2', removedName: 'X', byCaptain: true });
  expect(sent().map((c) => c.userId)).toEqual(['u2']);
});

it('adresse : la ville n’est pas répétée', () => {
  expect(clubPlace({ address: '12 rue du Padel, 75011 Paris', city: 'Paris' })).toBe('12 rue du Padel, 75011 Paris');
  expect(clubPlace({ address: '12 rue du Padel', city: 'Paris' })).toBe('12 rue du Padel, Paris');
  expect(clubPlace({ address: null, city: null })).toBe('');
});

it('agenda : lignes de 75 octets au plus, accents intacts, même identifiant que la page', () => {
  const ics = buildIcs({
    id: 't1', name: 'Tournoi d’été très très long, '.repeat(6), startTime: new Date('2026-07-01T16:00:00Z'), endTime: null,
    clubName: 'Padel', place: '', pageUrl: 'https://x.fr/t1',
  }, new Date('2026-06-01T00:00:00Z'));
  expect(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
  expect(ics.replace(/\r\n /g, '')).toContain('d’été très très long\\, ');
  expect(ics).toContain('UID:tournament-t1@palova');
  expect(ics).toContain('DTEND:20260701T180000Z');
});
