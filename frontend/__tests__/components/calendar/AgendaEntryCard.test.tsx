import { render, screen, fireEvent } from '@testing-library/react';
import { AgendaEntryCard } from '../../../components/calendar/AgendaEntryCard';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { ACCENTS } from '../../../lib/theme/theme';

// La carte embarque ReservationPlayersInline (branche titulaire), qui ouvre une conversation
// en mobile (openDm → router.push) : sans contexte App Router, `useRouter` lève un invariant.
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const tournamentItem = {
  kind: 'tournament' as const,
  id: 't1',
  start: '2030-01-01T10:00:00Z',
  past: false,
  reg: {
    id: 'reg1',
    status: 'CONFIRMED',
    captain: { id: 'u1', firstName: 'Emil', lastName: 'N', email: 'e@x.fr', phone: null },
    partner: { id: 'u2', firstName: 'Marc', lastName: 'Dupont', email: 'm@x.fr', phone: null },
    tournament: {
      id: 't1', name: 'Open', category: 'P500', gender: 'MEN',
      sport: { key: 'tennis', name: 'Tennis' },
      startTime: '2030-01-01T10:00:00Z', endTime: null,
      club: { slug: 'demo', name: 'Demo', timezone: 'Europe/Paris' },
    },
  },
};

const baseProps = {
  now: Date.parse('2029-12-01T00:00:00Z'),
  localSlug: null,
  token: null,
  onCancel: jest.fn(),
  onPlayersChanged: jest.fn(),
  onOpenChat: jest.fn(),
};

describe('AgendaEntryCard — places G/D persistées (lecture seule)', () => {
  it('un participant padel avec slot: 1 rend à droite (donnée serveur, pas l\'ordre d\'arrivée)', () => {
    const item = {
      kind: 'reservation' as const,
      id: 'r1',
      start: '2020-01-01T10:00:00Z',
      past: true,
      r: {
        id: 'r1', startTime: '2020-01-01T10:00:00Z', endTime: '2020-01-01T11:00:00Z',
        status: 'CONFIRMED', totalPrice: '25',
        resource: { id: 'res1', name: 'Terrain 1', sport: { key: 'padel', name: 'Padel' }, club: { name: 'Demo', slug: 'demo', timezone: 'Europe/Paris' } },
        capacity: 4,
        participants: [
          { id: 'p1', userId: 'u1', isOrganizer: true, firstName: 'Paul', lastName: 'B', avatarUrl: null, team: 1, slot: 1 },
        ],
      },
    };
    render(
      <ThemeProvider>
        <AgendaEntryCard {...baseProps} item={item as any} />
      </ThemeProvider>,
    );
    expect(screen.getByText('Paul B').closest('[data-player-slot]')).toHaveAttribute('data-player-slot', 'D');
  });

  // Retrait du pseudo (2026-07-29) : la fixture en garde un EXPRÈS — les payloads le portent
  // encore — pour verrouiller qu'il n'est plus jamais préféré au nom.
  it('affiche le nom d un participant même quand le payload porte un pseudo', () => {
    const item = {
      kind: 'reservation' as const,
      id: 'r1',
      start: '2020-01-01T10:00:00Z',
      past: true,
      r: {
        id: 'r1', startTime: '2020-01-01T10:00:00Z', endTime: '2020-01-01T11:00:00Z',
        status: 'CONFIRMED', totalPrice: '25',
        resource: { id: 'res1', name: 'Terrain 1', sport: { key: 'padel', name: 'Padel' }, club: { name: 'Demo', slug: 'demo', timezone: 'Europe/Paris' } },
        capacity: 4,
        participants: [
          { id: 'p1', userId: 'u1', isOrganizer: true, firstName: 'Jean', lastName: 'Dupont', pseudo: 'padlo', avatarUrl: null, team: 1, slot: 0 },
        ],
      },
    };
    render(
      <ThemeProvider>
        <AgendaEntryCard {...baseProps} item={item as any} />
      </ThemeProvider>,
    );
    expect(screen.getByText('Jean Dupont')).toBeInTheDocument();
    expect(screen.queryByText('padlo')).not.toBeInTheDocument();
  });
});

describe('AgendaEntryCard — badge sport', () => {
  it('préfixe le sport aux chips quand showSport', () => {
    render(
      <ThemeProvider>
        <AgendaEntryCard {...baseProps} item={tournamentItem as any} showSport />
      </ThemeProvider>,
    );
    expect(screen.getByText(/Tennis · P500 · Messieurs/)).toBeInTheDocument();
    expect(screen.getByText('Demo')).toBeInTheDocument(); // club (marqueur, plateforme)
  });

  it('sans showSport, pas de préfixe sport', () => {
    render(
      <ThemeProvider>
        <AgendaEntryCard {...baseProps} item={tournamentItem as any} showSport={false} />
      </ThemeProvider>,
    );
    expect(screen.getByText('P500 · Messieurs')).toBeInTheDocument();
    expect(screen.queryByText(/Tennis · P500/)).not.toBeInTheDocument();
  });
});

describe('AgendaEntryCard — marqueur club (entrée d\'un autre club)', () => {
  const foreignProps = { ...baseProps, localSlug: 'autre-club' };
  const tintedItem = () => {
    const it = JSON.parse(JSON.stringify(tournamentItem));
    it.reg.tournament.club.accentColor = '#34b27b';
    return it;
  };

  it('tournoi étranger : bandeau teinté au club, chip club, carte-lien', () => {
    const { container } = render(
      <ThemeProvider>
        <AgendaEntryCard {...foreignProps} item={tintedItem() as any} />
      </ThemeProvider>,
    );
    expect(container.querySelector('[data-club-stripe]')).toHaveStyle({ background: ACCENTS.blue });
    expect(screen.getByText('Demo').tagName).toBe('SPAN'); // chip
    // comportement carte-lien étranger inchangé
    expect(container.querySelector('a[href]')).toBeInTheDocument();
  });

  it('entrée du club courant : pas de chip club (texte simple), lien Gérer inline (pas de carte-lien)', () => {
    render(
      <ThemeProvider>
        <AgendaEntryCard {...baseProps} localSlug="demo" item={tournamentItem as any} />
      </ThemeProvider>,
    );
    const club = screen.getByText('Demo');
    expect(club).not.toHaveStyle('padding: 5px 10px'); // pas une chip
    expect(screen.getByText('P500 · Messieurs')).toBeInTheDocument();
    // Non-foreign : un lien "Gérer" inline existe (children), mais ce n'est PAS toute la
    // carte qui est un <a> (contrairement au cas étranger, cf. test précédent).
    expect(screen.getByRole('link', { name: 'Gérer' })).toBeInTheDocument();
  });

  it('plateforme (localSlug null) : chip club présente', () => {
    render(
      <ThemeProvider>
        <AgendaEntryCard {...baseProps} item={tintedItem() as any} />
      </ThemeProvider>,
    );
    expect(screen.getByText('Demo').tagName).toBe('SPAN');
  });

  it('accentColor absent : le tournoi garde son liseré bleu', () => {
    const { container } = render(
      <ThemeProvider>
        <AgendaEntryCard {...foreignProps} item={tournamentItem as any} />
      </ThemeProvider>,
    );
    expect(container.querySelector('[data-club-stripe]')).toHaveStyle({ background: ACCENTS.blue });
  });

  it('cours d\'un autre club : chip présente, lien /cours inchangé (pas de carte-lien)', () => {
    const lessonItem = {
      kind: 'lesson' as const,
      id: 'l1',
      start: '2030-01-01T10:00:00Z',
      past: false,
      enrollment: {
        enrollmentId: 'l1', status: 'CONFIRMED',
        lesson: {
          id: 'lesson-1', clubId: 'c2', lessonKind: 'COLLECTIVE', allowSelfEnroll: true, capacity: 4,
          confirmedCount: 1, waitlistCount: 0, seriesId: null,
          coach: { name: 'Coach X', photoUrl: null },
          reservation: { startTime: '2030-01-01T10:00:00Z', endTime: '2030-01-01T11:00:00Z', resource: { name: 'Court 2' } },
          club: { slug: 'club-cours', name: 'Bordeaux Pala', timezone: 'Europe/Paris', accentColor: '#bda6ff' },
        },
      },
    };
    const { container } = render(
      <ThemeProvider>
        <AgendaEntryCard {...foreignProps} item={lessonItem as any} />
      </ThemeProvider>,
    );
    expect(container.querySelector('[data-club-stripe]')).toHaveStyle({ background: ACCENTS.apricot });
    expect(screen.getByText('Bordeaux Pala').tagName).toBe('SPAN');
    expect(container.querySelector('a[href="/cours/lesson-1"]')).toBeInTheDocument();
  });
});

describe('AgendaEntryCard — tournoi : équipe affichée quand connue', () => {
  it('affiche « Équipe : Prénom Nom & Prénom Nom » quand captain/partner sont fournis', () => {
    render(
      <ThemeProvider>
        <AgendaEntryCard {...baseProps} localSlug="demo" item={tournamentItem as any} />
      </ThemeProvider>,
    );
    expect(screen.getByText(/Emil N & Marc Dupont/)).toBeInTheDocument();
  });

  it('ne plante pas quand captain/partner sont absents du payload (fixture minimale)', () => {
    const minimal = { ...tournamentItem, reg: { id: 'reg1', status: 'CONFIRMED', tournament: tournamentItem.reg.tournament } };
    expect(() => render(
      <ThemeProvider>
        <AgendaEntryCard {...baseProps} localSlug="demo" item={minimal as any} />
      </ThemeProvider>,
    )).not.toThrow();
    expect(screen.queryByText(/Équipe :/)).not.toBeInTheDocument();
  });
});

describe('AgendaEntryCard — carte alignée sur Mes parties (padel, non-étranger)', () => {
  it('affiche le chip de places et transmet le clic Discuter via onOpenChat', () => {
    const onOpenChat = jest.fn();
    const item = {
      kind: 'reservation' as const,
      id: 'r1',
      start: '2030-01-01T10:00:00Z',
      past: false,
      r: {
        id: 'r1', startTime: '2030-01-01T10:00:00Z', endTime: '2030-01-01T11:00:00Z',
        status: 'CONFIRMED', totalPrice: '25', visibility: 'PUBLIC',
        resource: { id: 'res1', name: 'Terrain 1', sport: { key: 'padel', name: 'Padel' }, club: { name: 'Demo', slug: 'demo', timezone: 'Europe/Paris' } },
        capacity: 4,
        participants: [
          { id: 'p1', userId: 'u1', isOrganizer: true, firstName: 'Paul', lastName: 'B', avatarUrl: null, team: 1, slot: 0 },
        ],
      },
    };
    render(
      <ThemeProvider>
        <AgendaEntryCard {...baseProps} token="abc" item={item as any} onOpenChat={onOpenChat} />
      </ThemeProvider>,
    );
    expect(screen.getByText('3 places')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Discuter/ }));
    expect(onOpenChat).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }));
  });
});

describe('AgendaEntryCard — réservation non-padel, invité : pas de fanion « Vous jouez »', () => {
  it('l’agenda n’affiche plus « Vous jouez » (redondant : tout ce qui y figure engage déjà le viewer ; le rôle invité se lit au badge ORGA du roster et au bouton Quitter)', () => {
    const item = {
      kind: 'reservation' as const,
      id: 'r2',
      start: '2030-01-01T10:00:00Z',
      past: false,
      r: {
        id: 'r2', startTime: '2030-01-01T10:00:00Z', endTime: '2030-01-01T11:00:00Z',
        status: 'CONFIRMED', totalPrice: '20', visibility: 'PRIVATE', viewerIsOrganizer: false,
        resource: { id: 'res2', name: 'Court tennis 1', sport: { key: 'tennis', name: 'Tennis' }, club: { name: 'Demo', slug: 'demo', timezone: 'Europe/Paris' } },
        capacity: 2,
        participants: [
          { id: 'p1', userId: 'u1', isOrganizer: true, firstName: 'Paul', lastName: 'B', avatarUrl: null },
          { id: 'p2', userId: 'u2', isOrganizer: false, firstName: 'Ana', lastName: 'C', avatarUrl: null },
        ],
      },
    };
    render(
      <ThemeProvider>
        <AgendaEntryCard {...baseProps} item={item as any} />
      </ThemeProvider>,
    );
    expect(screen.queryByText('Vous jouez')).not.toBeInTheDocument();
    // Depuis que le tennis a la même carte que le padel, le bandeau porte les places restantes
    // (ici aucune) plutôt que le statut brut de la réservation.
    expect(screen.getByText('Complet')).toBeInTheDocument();
  });
});

// ⚠️ Le tennis a des parties ouvertes depuis le 2026-08-22 — mais l'agenda le renvoyait encore
// sur le billet générique : ni chip de places, ni mini-terrain, ni « Discuter » alors que le
// serveur sert le fil, ni « Partager » alors que /parties/[id] l'affiche. Le prédicat est
// `sportHasOpenMatches`, jamais `=== 'padel'`.
describe('AgendaEntryCard — le tennis a la même carte que le padel', () => {
  const tennisItem = {
    kind: 'reservation' as const,
    id: 'r3',
    start: '2030-01-01T10:00:00Z',
    past: false,
    r: {
      id: 'r3', startTime: '2030-01-01T10:00:00Z', endTime: '2030-01-01T11:00:00Z',
      status: 'CONFIRMED', totalPrice: '25', visibility: 'PUBLIC', viewerIsOrganizer: true,
      resource: { id: 'res3', name: 'Tennis Central', sport: { key: 'tennis', name: 'Tennis' }, club: { name: 'Demo', slug: 'demo', timezone: 'Europe/Paris' } },
      capacity: 2,
      participants: [
        { id: 'p1', userId: 'u1', isOrganizer: true, firstName: 'Paul', lastName: 'B', avatarUrl: null, team: 1, slot: 0 },
      ],
    },
  };

  it('titulaire : chip de places, mini-terrain avec place libre en face, Discuter', () => {
    const onOpenChat = jest.fn();
    render(
      <ThemeProvider>
        <AgendaEntryCard {...baseProps} token="abc" item={tennisItem as any} onOpenChat={onOpenChat} />
      </ThemeProvider>,
    );
    expect(screen.getByText('1 place')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Ajouter un joueur à l'équipe 2/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Discuter/ }));
    expect(onOpenChat).toHaveBeenCalledWith(expect.objectContaining({ id: 'r3' }));
  });

  // ⚠️ Le squash n'a PAS de parties ouvertes et a quand même deux camps : il a donc le
  // mini-terrain, mais aucun « Discuter » / « Partager » (gardés par `visibility === 'PUBLIC'`,
  // que le serveur refuse hors padel/tennis). C'est ce test qui tient les deux questions
  // séparées à l'écran.
  it('squash : mini-terrain, mais ni Discuter ni Partager', () => {
    const item = {
      ...tennisItem,
      id: 'r4',
      r: {
        ...tennisItem.r, id: 'r4', visibility: 'PRIVATE',
        resource: { ...tennisItem.r.resource, name: 'Squash 1', sport: { key: 'squash', name: 'Squash' } },
      },
    };
    render(
      <ThemeProvider>
        <AgendaEntryCard {...baseProps} token="abc" item={item as any} />
      </ThemeProvider>,
    );
    expect(screen.getByText('1 place')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Ajouter un joueur à l'équipe 2/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Discuter/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Partager/ })).not.toBeInTheDocument();
  });

  // Non-vacuité du prédicat : il reste une LISTE explicite. Un sport qui n'oppose pas deux camps
  // (une salle, un mur d'entraînement — rien n'interdit d'en poser un au catalogue) garde le
  // billet générique : un « VS » y serait faux.
  it('sport hors catalogue d’opposition : billet générique et liste plate', () => {
    const item = {
      ...tennisItem,
      id: 'r5',
      r: { ...tennisItem.r, id: 'r5', resource: { ...tennisItem.r.resource, sport: { key: 'fitness', name: 'Fitness' } } },
    };
    render(
      <ThemeProvider>
        <AgendaEntryCard {...baseProps} token="abc" item={item as any} />
      </ThemeProvider>,
    );
    expect(screen.getByText('Confirmée')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ajouter un joueur à l'équipe 2/ })).not.toBeInTheDocument();
  });
});
