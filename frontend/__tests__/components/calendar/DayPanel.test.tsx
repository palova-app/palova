import { render, screen, fireEvent } from '@testing-library/react';
import { DayPanel } from '../../../components/calendar/DayPanel';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { buildCalendarEntries, agendaKindMeta } from '../../../lib/agenda/calendar';
import { MyReservation, MyTournamentRegistration, MyEventRegistration } from '../../../lib/api';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));

// startTime in the future so isCancellationOpen returns true (no cutoff configured).
const futureStart = (() => { const d = new Date(Date.now() + 48 * 3600e3); d.setUTCHours(16, 0, 0, 0); return d.toISOString(); })();
const futureEnd   = (() => { const d = new Date(Date.now() + 48 * 3600e3); d.setUTCHours(17, 30, 0, 0); return d.toISOString(); })();

const reservation: MyReservation = {
  id: 'res-1',
  startTime: futureStart,
  endTime: futureEnd,
  status: 'CONFIRMED',
  totalPrice: '37.50',
  viewerIsOrganizer: true,
  resource: { id: 'court-1', name: 'Court 1', club: { name: 'Padel Arena', slug: 'padel-arena', timezone: 'Europe/Paris' } },
  capacity: 4,
  participants: [],
};

const registration = {
  id: 'reg-1',
  status: 'CONFIRMED',
  createdAt: '2026-06-01T10:00:00.000Z',
  captain: { id: 'u1', firstName: 'Emil', lastName: 'N', email: 'e@x.fr', phone: null },
  partner: { id: 'u2', firstName: 'Marc', lastName: 'Dupont', email: 'm@x.fr', phone: null },
  captainLicense: null,
  partnerLicense: null,
  tournament: {
    id: 't-1', clubId: 'club-demo', clubSportId: 'cs-1', name: 'P100 Messieurs', category: 'P100',
    gender: 'MEN', description: null,
    startTime: '2026-06-13T07:00:00.000Z', endTime: '2026-06-14T16:00:00.000Z',
    registrationDeadline: '2026-06-11T22:00:00.000Z', maxTeams: 16, entryFee: null,
    status: 'PUBLISHED', confirmedCount: 4, waitlistCount: 0,
    club: { slug: 'padel-arena', name: 'Padel Arena', timezone: 'Europe/Paris' },
  },
} as MyTournamentRegistration;

const eventReg = {
  id: 'evt-1',
  status: 'CONFIRMED',
  event: {
    id: 'ev-1', clubId: 'club-demo', name: 'Mêlée du vendredi', kind: 'MELEE', description: null,
    startTime: '2026-06-12T17:00:00.000Z', endTime: '2026-06-12T20:00:00.000Z',
    registrationDeadline: '2026-06-12T12:00:00.000Z', capacity: 16, price: null, memberOnly: false,
    status: 'PUBLISHED', confirmedCount: 6, waitlistCount: 0,
    club: { slug: 'padel-arena', name: 'Padel Arena', timezone: 'Europe/Paris' },
  },
} as MyEventRegistration;

const NOW = new Date('2026-06-10T12:00:00.000Z');
const entries = buildCalendarEntries([reservation], [registration], [], [], NOW);

function renderPanel(props: Partial<React.ComponentProps<typeof DayPanel>> = {}) {
  return render(
    <ThemeProvider>
      <DayPanel
        dayKey="2026-06-12" entries={entries} localSlug={null}
        token="abc" now={Date.now()}
        onCancel={jest.fn()} onPlayersChanged={jest.fn()} onOpenChat={jest.fn()}
        onReserve={jest.fn()} reserveLabel="Réserver un créneau" {...props}
      />
    </ThemeProvider>,
  );
}

describe('DayPanel', () => {
  it.each([
    ['été', '2026-06-12T16:00:00.000Z', '2026-06-12T17:30:00.000Z', '2026-06-10T12:00:00.000Z', '18h00–19h30'],
    ['hiver', '2026-12-12T16:00:00.000Z', '2026-12-12T17:30:00.000Z', '2026-12-10T12:00:00.000Z', '17h00–18h30'],
  ])('affiche terrain, horaires de Paris et prix en %s', (_season, startTime, endTime, nowIso, expectedHours) => {
    const fixedNow = new Date(nowIso);
    const fixedReservation = { ...reservation, startTime, endTime };
    renderPanel({
      dayKey: startTime.slice(0, 10),
      entries: buildCalendarEntries([fixedReservation], [], [], [], fixedNow),
      now: fixedNow.getTime(),
    });
    expect(screen.getByText('Court 1')).toBeInTheDocument();
    expect(screen.getByText(expectedHours)).toBeInTheDocument();
    expect(screen.getByText(/37.5/)).toBeInTheDocument();
  });

  it('déclenche onCancel depuis la carte réservation', () => {
    const onCancel = jest.fn();
    renderPanel({ onCancel });
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(onCancel).toHaveBeenCalledWith(reservation);
  });

  it('ne propose jamais « Déplacer » (fonctionnalité retirée), garde « Annuler »', () => {
    renderPanel();
    expect(screen.queryByRole('button', { name: 'Déplacer' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Annuler' })).toBeInTheDocument();
  });

  it('affiche la carte tournoi avec un lien Gérer vers la page du tournoi (sous-domaine club)', () => {
    renderPanel();
    expect(screen.getByText('P100 Messieurs')).toBeInTheDocument();
    expect(screen.getByText(/Marc Dupont/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Gérer/ })).toHaveAttribute('href', expect.stringContaining('/tournois/t-1'));
  });

  it('affiche la carte event avec un lien Voir vers la fiche event (sous-domaine club)', () => {
    // rendu par défaut = plateforme (localSlug null) → le nom du club vit dans la chip du marqueur
    renderPanel({ entries: buildCalendarEntries([], [], [eventReg], [], NOW), dayKey: '2026-06-12' });
    expect(screen.getByText('Mêlée du vendredi')).toBeInTheDocument();
    expect(screen.getByText('Mêlée')).toBeInTheDocument(); // sous-titre kind, sans le nom du club
    expect(screen.getByText('Padel Arena').tagName).toBe('SPAN'); // chip club
    expect(screen.getByRole('link', { name: /Voir/ })).toHaveAttribute('href', expect.stringContaining('/events/ev-1'));
  });

  it('jour vide : message + bouton réserver', () => {
    const onReserve = jest.fn();
    renderPanel({ entries: [], onReserve });
    expect(screen.getByText(/Rien ce jour-là/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Réserver un créneau' }));
    expect(onReserve).toHaveBeenCalled();
  });

  it('résa d un AUTRE club (localSlug différent) : pas d actions, mais un lien vers l app du club', () => {
    renderPanel({ entries: buildCalendarEntries([reservation], [], [], [], NOW), localSlug: 'un-autre-club' });
    expect(screen.queryByRole('button', { name: 'Annuler' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Joueurs' })).toBeNull();
    expect(screen.getByRole('link', { name: /Voir/ })).toHaveAttribute('href', expect.stringContaining('/me/reservations'));
  });

  it('marqueur club : bandeaux teintés (fallback blue sans accentColor) + chip club sur les entrées d\'un autre club', () => {
    renderPanel({
      entries: buildCalendarEntries([reservation], [registration], [], [], NOW),
      localSlug: 'un-autre-club',
    });
    // le nom du club vit dans les chips, plus dans le texte des sous-titres
    for (const chip of screen.getAllByText('Padel Arena')) expect(chip.tagName).toBe('SPAN');
    // comportement inchangé : le bouton Annuler reste absent, le lien Voir présent
    expect(screen.queryByRole('button', { name: 'Annuler' })).toBeNull();
  });

  it('marqueur club absent pour les entrées du club courant (club en texte simple, pas une chip)', () => {
    renderPanel({
      entries: buildCalendarEntries([reservation], [registration], [], [], NOW),
      localSlug: 'padel-arena',
    });
    expect(screen.getByText('P100 · Messieurs')).toBeInTheDocument();
    // « Padel Arena » apparaît deux fois (clubLabel de la résa ET du tournoi, tous deux du
    // club courant) : dans les deux cas en texte simple, jamais en chip.
    const clubs = screen.getAllByText('Padel Arena');
    expect(clubs.length).toBeGreaterThan(0);
    for (const club of clubs) expect(club).not.toHaveStyle('padding: 5px 10px'); // pas une chip
  });

  it('marqueur club sur un cours d\'un autre club (bandeau teinté + chip ajoutée — il n\'y avait pas de nom de club)', () => {
    const lessonEnrollment = {
      enrollmentId: 'l1', status: 'CONFIRMED',
      lesson: {
        id: 'lesson-1', clubId: 'c2', lessonKind: 'COLLECTIVE', allowSelfEnroll: true, capacity: 4,
        confirmedCount: 1, waitlistCount: 0, seriesId: null,
        coach: { name: 'Coach X', photoUrl: null },
        reservation: { startTime: futureStart, endTime: futureEnd, resource: { name: 'Court 2' } },
        club: { slug: 'club-cours', name: 'Bordeaux Pala', timezone: 'Europe/Paris', accentColor: '#bda6ff' },
      },
    };
    const { container } = renderPanel({
      entries: buildCalendarEntries([], [], [], [lessonEnrollment as any], NOW),
      localSlug: 'un-autre-club',
    });
    const band = container.querySelector('[data-agenda-band]');
    expect((band?.parentElement as HTMLElement).style.getPropertyValue('--activity-tint')).toBe(agendaKindMeta('lesson').color);
    const clubChip = screen.getByText('Bordeaux Pala');
    expect(clubChip.tagName).toBe('SPAN');
    expect(clubChip).toHaveStyle({ background: '#bda6ff55' });
  });

  it('ne propose pas d actions sur une réservation passée', () => {
    const pastRes = { ...reservation, startTime: '2026-06-01T16:00:00.000Z', endTime: '2026-06-01T17:00:00.000Z' };
    renderPanel({ entries: buildCalendarEntries([pastRes], [], [], [], NOW) });
    expect(screen.queryByRole('button', { name: 'Déplacer' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Annuler' })).toBeNull();
  });

  // Le calendrier est la seule liste qui mélange passé et à venir : l'opacité seule ne dit pas
  // qu'une partie est jouée, et le titre du panneau ne donne qu'une date.
  describe('pastille « Terminé »', () => {
    const todayDayKey = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const resAt = (id: string, start: Date): MyReservation => ({
      ...reservation, id,
      startTime: start.toISOString(), endTime: new Date(start.getTime() + 90 * 60e3).toISOString(),
    });

    it('entrée déjà jouée du jour courant → « Terminé »', () => {
      const played = resAt('res-today', new Date(Date.now() - 4.5 * 3600e3));
      renderPanel({ entries: buildCalendarEntries([played], [], [], [], new Date()), dayKey: todayDayKey });
      expect(screen.getByText('Terminé')).toBeInTheDocument();
    });

    it('entrée d un jour révolu → « Terminé » aussi (la date seule ne dit pas « c est fini »)', () => {
      const old = { ...reservation, startTime: '2026-06-01T16:00:00.000Z', endTime: '2026-06-01T17:30:00.000Z' };
      renderPanel({ entries: buildCalendarEntries([old], [], [], [], NOW), dayKey: '2026-06-01' });
      expect(screen.getByText('Terminé')).toBeInTheDocument();
    });

    it('entrée à venir → pas de pastille', () => {
      const later = resAt('res-later', new Date(Date.now() + 3 * 3600e3));
      renderPanel({ entries: buildCalendarEntries([later], [], [], [], new Date()), dayKey: todayDayKey });
      expect(screen.queryByText('Terminé')).not.toBeInTheDocument();
    });
  });

  it('affiche les pastilles joueurs et les places libres pour une réservation', () => {
    const future = new Date(Date.now() + 48 * 3600e3).toISOString();
    const resWithPlayers: MyReservation = {
      id: 'res-pills',
      startTime: future,
      endTime: future,
      status: 'CONFIRMED',
      totalPrice: '25',
      viewerIsOrganizer: true,
      capacity: 4,
      participants: [
        { id: 'p1', userId: 'u-org',  firstName: 'Org',  lastName: 'A',       avatarUrl: null, isOrganizer: true },
        { id: 'p2', userId: 'u-emma', firstName: 'Emma', lastName: 'Bernard', avatarUrl: null, isOrganizer: false },
      ],
      resource: { id: 'court-1', name: 'Terrain 2', club: { name: 'Bordeaux Pala', slug: 'bordeaux-pala', timezone: 'Europe/Paris' } },
    };
    renderPanel({
      entries: buildCalendarEntries([resWithPlayers], [], [], [], NOW),
      dayKey: new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(future)),
      localSlug: 'bordeaux-pala',
    });
    expect(screen.getByText('Terrain 2')).toBeInTheDocument();
    expect(screen.getByText('Org A')).toBeInTheDocument();
    expect(screen.getByText('Emma Bernard')).toBeInTheDocument();
    // Édition ouverte : la 1re place libre devient le bouton « Ajouter un joueur », l'autre reste « Place libre ».
    expect(screen.getByRole('button', { name: /Ajouter un joueur/ })).toBeInTheDocument();
    expect(screen.getAllByText('Place libre')).toHaveLength(1);
  });
});

describe('DayPanel — carte alignée sur Mes parties (padel, non-étranger)', () => {
  const padelRes: MyReservation = {
    id: 'res-padel',
    startTime: futureStart,
    endTime: futureEnd,
    status: 'CONFIRMED',
    totalPrice: '25',
    visibility: 'PUBLIC',
    viewerIsOrganizer: true,
    resource: { id: 'court-1', name: 'Court 1', sport: { key: 'padel', name: 'Padel' }, club: { name: 'Padel Arena', slug: 'padel-arena', timezone: 'Europe/Paris' } },
    capacity: 4,
    participants: [
      { id: 'p1', userId: 'u-org', isOrganizer: true, firstName: 'Org', lastName: 'A', avatarUrl: null },
    ],
  };

  it('affiche le chip de places et transmet le clic Discuter via onOpenChat', () => {
    const onOpenChat = jest.fn();
    renderPanel({
      entries: buildCalendarEntries([padelRes], [], [], [], NOW),
      onOpenChat,
    });
    expect(screen.getByText('3 places')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Discuter/ }));
    expect(onOpenChat).toHaveBeenCalledWith(expect.objectContaining({ id: 'res-padel' }));
  });

  it('transmet existingMatchStatus via matchStatusFor pour une résa passée', () => {
    const pastRes = { ...padelRes, startTime: '2020-01-01T10:00:00Z', endTime: '2020-01-01T11:00:00Z' };
    renderPanel({
      entries: buildCalendarEntries([pastRes], [], [], [], NOW),
      matchStatusFor: () => 'CONFIRMED',
    });
    expect(screen.getByText('Résultat enregistré')).toBeInTheDocument();
  });
});
