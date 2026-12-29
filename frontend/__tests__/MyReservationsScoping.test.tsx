import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import MyReservationsPage from '../app/me/reservations/page';
import { ThemeProvider } from '../lib/theme/ThemeProvider';
import { AGENDA_SCOPE_KEY } from '../lib/agenda/agendaScope';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  usePathname: () => '/me/reservations',
}));

jest.mock('../lib/hooks/useAuth', () => ({
  useAuth: () => ({ token: 'abc', ready: true, clubId: null }),
  logout: jest.fn(),
}));
jest.mock('../components/layout/ClubNav', () => ({ ClubNav: () => <div data-testid="nav" /> }));
jest.mock('../components/layout/ProfileMenu', () => ({ ProfileMenu: () => <div data-testid="profile" /> }));

// useClub mutable : chaque test règle le club courant.
let mockClubState: { slug: string | null; club: { id?: string; name: string; levelSystemEnabled?: boolean } | null };
jest.mock('../lib/club/ClubProvider', () => ({ useClub: () => mockClubState }));

jest.mock('../lib/api', () => ({
  assetUrl: (p: string | null) => p,
  api: {
    getMyReservations: jest.fn(),
    // La page lit l'identité du viewer (chat : mes bulles, droit de modération).
    getMyProfile: jest.fn().mockResolvedValue({ id: 'me' }),
    getMyTournaments: jest.fn(),
    getMyEvents: jest.fn(),
    getMyLessons: jest.fn().mockResolvedValue([]),
    cancelReservation: jest.fn(),
    leaveOpenMatch: jest.fn().mockResolvedValue({ id: 'r' }),
    getMyMatches: jest.fn().mockResolvedValue([]),
    getMatchesToRecord: jest.fn().mockResolvedValue([]),
    getMatchesToConfirm: jest.fn().mockResolvedValue([]),
    recordMatchResult: jest.fn(),
    getMyQuotaStatus: jest.fn().mockResolvedValue(null),
  },
}));
import { api } from '../lib/api';
const mocked = api as jest.Mocked<typeof api>;

const CLUB_ID = 'club-1';
const future = (() => { const d = new Date(Date.now() + 24 * 3600e3); d.setUTCHours(12, 0, 0, 0); return d; })();
const mkRes = (id: string, slug: string, name: string, over: Record<string, unknown> = {}) => ({
  id,
  startTime: future.toISOString(),
  endTime: new Date(future.getTime() + 3600e3).toISOString(),
  status: 'CONFIRMED',
  totalPrice: '25.00',
  viewerIsOrganizer: true,
  resource: { id: `court-${id}`, name, club: { name: slug, slug, timezone: 'Europe/Paris' } },
  ...over,
});

const onClubHost = () => { mockClubState = { slug: 'padel-arena', club: { id: CLUB_ID, name: 'Padel Arena' } }; };

/** Match décidé et gagné, dans le club `slug` — de quoi alimenter l'agrégat « Votre jeu ». */
const mkMatch = (matchId: string, slug: string) => ({
  matchId, reservationId: `r-${matchId}`, status: 'CONFIRMED',
  sets: [[6, 3], [6, 4]], playedAt: new Date(Date.now() - 86400e3).toISOString(),
  winningTeam: 1, myTeam: 1, myConfirmation: 'CONFIRMED',
  ratingAfter: 6, needsMyConfirmation: false, commentCount: 0,
  club: { name: slug, slug }, sport: { name: 'Padel' },
  resource: { name: 'Court 1' }, players: [],
});
const onPlatform = () => { mockClubState = { slug: null, club: null }; };

async function openUpcoming() {
  const view = render(<ThemeProvider><MyReservationsPage /></ThemeProvider>);
  fireEvent.click(await screen.findByText(/À venir/));
  return view;
}

// La portée de l'agenda est un choix du JOUEUR (« Ce club / Tous mes clubs », mémorisé par club),
// plus un réglage du club : son agenda lui appartient. Défaut = tous ses clubs.
describe('Mon agenda — portée choisie par le joueur', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mocked.getMyReservations.mockResolvedValue([
      mkRes('1', 'padel-arena', 'Court Local'),
      mkRes('2', 'autre-club', 'Court Autre'),
    ] as never);
    mocked.getMyTournaments.mockResolvedValue([] as never);
    mocked.getMyEvents.mockResolvedValue([] as never);
  });

  it('par défaut sur un hôte club : tous mes clubs sont visibles', async () => {
    onClubHost();
    await openUpcoming();
    expect(await screen.findByText('Court Local')).toBeInTheDocument();
    expect(screen.getByText('Court Autre')).toBeInTheDocument();
  });

  it('« Ce club » cloisonne au club courant', async () => {
    onClubHost();
    await openUpcoming();
    await screen.findByText('Court Autre');
    fireEvent.click(screen.getByRole('radio', { name: 'Ce club' }));
    await waitFor(() => expect(screen.queryByText('Court Autre')).toBeNull());
    expect(screen.getByText('Court Local')).toBeInTheDocument();
  });

  it('le choix est mémorisé par club et relu au chargement suivant', async () => {
    onClubHost();
    const first = await openUpcoming();
    await screen.findByText('Court Autre');
    fireEvent.click(screen.getByRole('radio', { name: 'Ce club' }));
    await waitFor(() => expect(window.localStorage.getItem(AGENDA_SCOPE_KEY(CLUB_ID))).toBe('club'));
    first.unmount(); // sinon les deux arbres cohabitent dans le body et les requêtes deviennent ambiguës

    // Nouveau montage : la préférence est reprise, sans repasser par le contrôle.
    render(<ThemeProvider><MyReservationsPage /></ThemeProvider>);
    fireEvent.click(await screen.findByText(/À venir/));
    await screen.findByText('Court Local');
    expect(screen.queryByText('Court Autre')).toBeNull();
  });

  it('l entrée d un autre club reste une carte-lien vers l app de ce club (contexte manquant ici)', async () => {
    onClubHost();
    const { container } = await openUpcoming();
    await screen.findByText('Court Autre');
    // L'entrée du club courant garde son action ; l'étrangère est une carte-lien.
    expect(screen.getByRole('button', { name: 'Annuler' })).toBeInTheDocument();
    expect(container.querySelector('a[href*="autre-club"]')).not.toBeNull();
  });

  it('sur la plateforme : vue globale, aucun contrôle de portée', async () => {
    onPlatform();
    await openUpcoming();
    expect(await screen.findByText('Court Local')).toBeInTheDocument();
    expect(screen.getByText('Court Autre')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Ce club' })).not.toBeInTheDocument();
  });

  it('marqueur club : la chip club n\'apparaît que sur l\'entrée étrangère (hôte club)', async () => {
    onClubHost();
    await openUpcoming();
    await screen.findByText('Court Autre');
    expect(screen.getByText('autre-club').tagName).toBe('SPAN'); // chip club (étrangère)
    const local = screen.getByText('padel-arena');
    expect(local.tagName).toBe('SPAN'); // club courant : span de présentation, pas une chip
    expect(local).not.toHaveStyle('padding: 5px 10px'); // pas une pastille Chip
  });

  it('plateforme : toutes les cartes portent le marqueur (chip) de leur club', async () => {
    onPlatform();
    await openUpcoming();
    await screen.findByText('Court Local');
    expect(screen.getByText('padel-arena').tagName).toBe('SPAN');
    expect(screen.getByText('autre-club').tagName).toBe('SPAN');
  });
});

describe('Mon agenda — ligne d\'info sur ce qui est masqué', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mocked.getMyReservations.mockResolvedValue([
      mkRes('1', 'padel-arena', 'Court Local'),
      mkRes('2', 'autre-club', 'Court Autre'),
    ] as never);
    mocked.getMyTournaments.mockResolvedValue([] as never);
    mocked.getMyEvents.mockResolvedValue([] as never);
  });

  it('portée « ce club » : signale ce qui est masqué et l élargit SUR PLACE', async () => {
    onClubHost();
    window.localStorage.setItem(AGENDA_SCOPE_KEY(CLUB_ID), 'club');
    render(<ThemeProvider><MyReservationsPage /></ThemeProvider>);

    expect(await screen.findByText(/Vous avez aussi 1 réservation à venir dans un autre club/)).toBeInTheDocument();
    // Le joueur peut désormais tout voir sans quitter la page (avant : lien vers la plateforme).
    fireEvent.click(screen.getByRole('button', { name: /Voir tous mes clubs/ }));
    await waitFor(() => expect(screen.queryByText(/Vous avez aussi/)).toBeNull());
    fireEvent.click(screen.getByText(/À venir/));
    expect(await screen.findByText('Court Autre')).toBeInTheDocument();
  });

  it('portée « tous mes clubs » : pas de ligne d info (rien n est masqué)', async () => {
    onClubHost();
    render(<ThemeProvider><MyReservationsPage /></ThemeProvider>);
    await screen.findByText(/À venir/);
    expect(screen.queryByText(/Vous avez aussi/)).toBeNull();
  });

  it('plateforme : pas de ligne d info (vue globale)', async () => {
    onPlatform();
    render(<ThemeProvider><MyReservationsPage /></ThemeProvider>);
    await screen.findByText(/À venir/);
    expect(screen.queryByText(/Vous avez aussi/)).toBeNull();
  });
});

describe('Mon agenda — onglet Matchs', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mocked.getMyReservations.mockResolvedValue([] as never);
    mocked.getMyTournaments.mockResolvedValue([] as never);
    mocked.getMyEvents.mockResolvedValue([] as never);
  });

  it('la page s appelle « Mon agenda » (elle porte bien plus que des réservations)', async () => {
    onClubHost();
    render(<ThemeProvider><MyReservationsPage /></ThemeProvider>);
    expect(await screen.findByText('Mon agenda')).toBeInTheDocument();
  });

  it('club avec niveau : l onglet « Matchs » est là (il a quitté /parties)', async () => {
    onClubHost();
    render(<ThemeProvider><MyReservationsPage /></ThemeProvider>);
    expect(await screen.findByText(/Matchs/)).toBeInTheDocument();
  });

  it('club sans système de niveau : pas d onglet « Matchs »', async () => {
    mockClubState = { slug: 'padel-arena', club: { id: CLUB_ID, name: 'Padel Arena', levelSystemEnabled: false } };
    render(<ThemeProvider><MyReservationsPage /></ThemeProvider>);
    expect(await screen.findByText('Mon agenda')).toBeInTheDocument();
    expect(screen.queryByText(/Matchs/)).not.toBeInTheDocument();
  });

  it('?vue=matchs ouvre directement l onglet Matchs (vieux liens e-mail)', async () => {
    onClubHost();
    window.history.replaceState(null, '', '/me/reservations?vue=matchs');
    render(<ThemeProvider><MyReservationsPage /></ThemeProvider>);
    expect(await screen.findByText('Aucun match enregistré.')).toBeInTheDocument();
    window.history.replaceState(null, '', '/me/reservations');
  });

  // L'onglet liste les matchs et les actions qui vont avec ; le tableau de bord du joueur
  // (niveau, forme, sets, partenaire favori, courbe) vit dans Mon profil › Niveau, à côté du
  // réglage de ce niveau. Une seule adresse pour cet objet.
  it('liste les matchs sans porter le tableau de bord du joueur', async () => {
    onClubHost();
    mocked.getMyMatches.mockResolvedValue([mkMatch('m1', 'padel-arena')] as never);
    window.history.replaceState(null, '', '/me/reservations?vue=matchs');
    render(<ThemeProvider><MyReservationsPage /></ThemeProvider>);
    expect(await screen.findByText(/Padel Arena Paris|Court 1/)).toBeInTheDocument();
    expect(screen.queryByText(/Votre niveau/)).toBeNull();
    expect(screen.queryByText(/Votre jeu/)).toBeNull();
    expect(screen.queryByText(/Progression/)).toBeNull();
    window.history.replaceState(null, '', '/me/reservations');
  });
});

describe('Mon agenda — créneau où je ne suis que joueur', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mocked.getMyTournaments.mockResolvedValue([] as never);
    mocked.getMyEvents.mockResolvedValue([] as never);
    mocked.leaveOpenMatch.mockClear();
  });

  it('« Quitter » libère ma place au lieu d annuler la réservation d un ami', async () => {
    onClubHost();
    mocked.getMyReservations.mockResolvedValue([
      mkRes('r-joined', 'padel-arena', 'Court Invité', { viewerIsOrganizer: false, myShare: 6.25 }),
    ] as never);
    await openUpcoming();

    await screen.findByText('Court Invité');
    expect(screen.queryByRole('button', { name: 'Annuler' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Quitter' }));

    expect(await screen.findByText('Quitter cette partie ?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Quitter la partie' }));
    await waitFor(() => expect(mocked.leaveOpenMatch).toHaveBeenCalledWith('padel-arena', 'r-joined', 'abc'));
  });

  it('affiche ma part, pas le total du créneau', async () => {
    onClubHost();
    mocked.getMyReservations.mockResolvedValue([
      mkRes('r-joined', 'padel-arena', 'Court Invité', { viewerIsOrganizer: false, myShare: 6.25 }),
    ] as never);
    await openUpcoming();
    expect(await screen.findByText('6,25€')).toBeInTheDocument();
    expect(screen.queryByText('25€')).toBeNull();
  });
});

// Mur ferme = l'agenda est cloisonne d'office (decision d'Emil, 2026-08-23) : plus de selecteur,
// plus de rappel « voir tous mes clubs », et rien des autres clubs a l'ecran.
describe('Mon agenda — club qui a ferme ses portes vers Palova', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mocked.getMyReservations.mockResolvedValue([
      mkRes('1', 'padel-arena', 'Court Local'),
      mkRes('2', 'autre-club', 'Court Autre'),
    ] as never);
    mocked.getMyTournaments.mockResolvedValue([] as never);
    mocked.getMyEvents.mockResolvedValue([] as never);
    mockClubState = { slug: 'padel-arena', club: { id: CLUB_ID, name: 'Padel Arena', showPlatformLinks: false } as never };
  });

  it('cloisonne au club courant malgre la preference « tous mes clubs »', async () => {
    window.localStorage.setItem(AGENDA_SCOPE_KEY(CLUB_ID), 'all');
    await openUpcoming();
    expect(await screen.findByText('Court Local')).toBeInTheDocument();
    expect(screen.queryByText('Court Autre')).toBeNull();
  });

  it('retire le selecteur de portee ET le rappel « voir tous mes clubs »', async () => {
    await openUpcoming();
    await screen.findByText('Court Local');
    expect(screen.queryByRole('radio', { name: 'Ce club' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Tous mes clubs' })).toBeNull();
    // Le rappel porterait un bouton qui rouvrirait la portee : un mur avec sa porte de sortie.
    expect(screen.queryByRole('button', { name: /Voir tous mes clubs/ })).toBeNull();
  });

  // Non-vacuite : mur ouvert, les deux surfaces sont bien la.
  it('mur ouvert : le selecteur revient et les autres clubs aussi', async () => {
    mockClubState = { slug: 'padel-arena', club: { id: CLUB_ID, name: 'Padel Arena', showPlatformLinks: true } as never };
    await openUpcoming();
    expect(await screen.findByText('Court Autre')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Ce club' })).toBeInTheDocument();
  });
});

// Le club choisit s'il previent quand meme le joueur (Reglages -> Visibilite).
describe('Mon agenda — mur ferme, ligne « reservations ailleurs »', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mocked.getMyReservations.mockResolvedValue([
      mkRes('1', 'padel-arena', 'Court Local'),
      mkRes('2', 'autre-club', 'Court Autre'),
    ] as never);
    mocked.getMyTournaments.mockResolvedValue([] as never);
    mocked.getMyEvents.mockResolvedValue([] as never);
  });

  const walled = (warn: boolean) => {
    mockClubState = { slug: 'padel-arena', club: { id: CLUB_ID, name: 'Padel Arena', showPlatformLinks: false, warnOtherClubBookings: warn } as never };
  };

  it('previent SANS bouton : la phrase dit ou chercher, rien ne rouvre la portee', async () => {
    walled(true);
    await openUpcoming();
    expect(await screen.findByText(/Vous avez aussi 1 r\u00e9servation \u00e0 venir dans un autre club\. Retrouvez-les sur leur site\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Voir tous mes clubs/ })).toBeNull();
    // ...et la reservation elle-meme reste cachee : la ligne annonce, elle ne montre pas.
    expect(screen.queryByText('Court Autre')).toBeNull();
  });

  it('coupee par le club : plus un mot', async () => {
    walled(false);
    await openUpcoming();
    await screen.findByText('Court Local');
    expect(screen.queryByText(/r\u00e9servation \u00e0 venir dans un autre club/)).toBeNull();
  });

  // Portes ouvertes, le rappel HISTORIQUE (avec son bouton) est intact : le nouveau reglage ne
  // doit rien changer la-bas. Sans ce test, on pourrait avoir double affichage sans le voir.
  it('mur ouvert : le rappel historique et son bouton, une seule fois', async () => {
    mockClubState = { slug: 'padel-arena', club: { id: CLUB_ID, name: 'Padel Arena', showPlatformLinks: true, warnOtherClubBookings: true } as never };
    window.localStorage.setItem(AGENDA_SCOPE_KEY(CLUB_ID), 'club');
    await openUpcoming();
    expect(await screen.findByRole('button', { name: /Voir tous mes clubs/ })).toBeInTheDocument();
    expect(screen.queryByText(/Retrouvez-les sur leur site/)).toBeNull();
  });
});
