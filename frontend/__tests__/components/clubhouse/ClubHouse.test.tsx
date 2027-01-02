import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { ClubHouse } from '../../../components/clubhouse/ClubHouse';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

let mockAuth: { token: string | null; clubId: string | null; ready: boolean } = { token: null, clubId: null, ready: true };
jest.mock('../../../lib/hooks/useAuth', () => ({ useAuth: () => mockAuth }));
const routerPush = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: routerPush }) }));

// Stub des sections pour tester l'ORDRE sans leur logique interne :
jest.mock('../../../components/clubhouse/OpenMatchesShowcase', () => ({ OpenMatchesShowcase: () => <div data-testid="sec-matches" /> }));
jest.mock('../../../components/clubhouse/OffersShowcase', () => ({ OffersShowcase: () => <div data-testid="sec-offers" /> }));
jest.mock('../../../components/clubhouse/ClubShowcase', () => ({ ClubShowcase: () => <div data-testid="sec-club" /> }));
jest.mock('../../../components/clubhouse/SponsorFlipDeck', () => ({ SponsorFlipDeck: () => <div data-testid="sec-sponsors" /> }));
// ⚠️ Ces testids ne commencent PAS par « sec- » : les tests d'ordre ci-dessous listent
// `getAllByTestId(/^sec-/)` et compareraient des index décalés par ces deux bannières.
jest.mock('@/components/playerRank/RankCourt', () => ({ RankCourt: ({ level }: { level?: boolean }) => <div data-testid="my-padel">{level && <a href="/classement">Classement du club</a>}</div> }));
jest.mock('../../../components/match/ResultsToConfirm', () => ({ ResultsToConfirm: () => <div data-testid="results-to-confirm" /> }));
jest.mock('../../../components/match/ResultsToRecord', () => ({ ResultsToRecord: () => <div data-testid="results-to-record" /> }));

jest.mock('../../../lib/api', () => ({
  assetUrl: (p: string | null) => p,
  api: {
    getClubAnnouncements: jest.fn().mockResolvedValue([]),
    getClubSponsors: jest.fn().mockResolvedValue([]),
    getClubTournaments: jest.fn().mockResolvedValue([]),
    getClubEvents: jest.fn().mockResolvedValue([]),
    getMyReservations: jest.fn().mockResolvedValue([]),
    // La carte d'agenda du Club-house utilise le même buildAgendaList que Mon agenda :
    // les 3 sources annexes doivent exister sur le mock (sinon le Promise.all casse).
    getMyTournaments: jest.fn().mockResolvedValue([]),
    getMyEvents: jest.fn().mockResolvedValue([]),
    getMyLessons: jest.fn().mockResolvedValue([]),
    getOpenMatches: jest.fn().mockResolvedValue([]),
    getClubPresentation: jest.fn().mockResolvedValue(null),
    getClubOffers: jest.fn().mockResolvedValue(null),
    getMyClubSubscriptions: jest.fn().mockResolvedValue([]),
    cancelReservation: jest.fn(),
    getMatchesToRecord: jest.fn().mockResolvedValue([]),
    getMatchesToConfirm: jest.fn().mockResolvedValue([]),
    getMyRating: jest.fn().mockResolvedValue(null),
    getMyMemberships: jest.fn().mockResolvedValue([]),
    getMyProfile: jest.fn().mockResolvedValue({ playingSide: null }),
  },
}));
import { api } from '../../../lib/api';
const mocked = api as jest.Mocked<typeof api>;

const club = {
  id: 'c1', slug: 'demo', name: 'Club Démo', timezone: 'Europe/Paris',
  accentColor: '#d6ff3f', logoUrl: null, coverImageUrl: null,
  clubSports: [{ id: 'cs1', durationsMin: [90], sport: { defaultDurationsMin: [90] }, resources: [] }],
} as never;
const wrap = () => render(<ThemeProvider><ClubHouse club={club} /></ThemeProvider>);
const clubWith = (sections: unknown) =>
  ({ ...(club as unknown as Record<string, unknown>), clubHouseSections: sections }) as never;
const wrapWith = (c: never) => render(<ThemeProvider><ClubHouse club={c} /></ThemeProvider>);

const pinned = { id: 'a1', title: 'Tournoi interne', body: 'Lots !', linkUrl: null, imageUrl: null, kind: 'INFO', validUntil: null, isPublished: true, pinned: true, createdAt: '2026-06-09', updatedAt: '' };
const regular = { id: 'a2', title: 'Créneaux du matin', body: 'Dès 8h.', linkUrl: null, imageUrl: null, kind: 'INFO', validUntil: null, isPublished: true, pinned: false, createdAt: '2026-06-08', updatedAt: '' };

/** Fixtures des sections v2 : tout est présent pour tester l'ordre. */
const fullSections = () => {
  mocked.getClubPresentation.mockResolvedValue({
    presentationText: 'Bienvenue', coverImageUrl: null, address: '1 rue', city: null,
    latitude: null, longitude: null, contactPhone: null, contactEmail: null, openingHoursText: null, photos: [],
  } as never);
  mocked.getOpenMatches.mockResolvedValue([{
    id: 'm1', resourceName: 'T1', startTime: new Date(Date.now() + 3600e3).toISOString(), endTime: new Date(Date.now() + 2 * 3600e3).toISOString(),
    maxPlayers: 4, spotsLeft: 2, full: false, viewerIsParticipant: false, viewerIsOrganizer: false, players: [], lastMessageAt: null, unreadCount: 0,
  }] as never);
  mocked.getClubOffers.mockResolvedValue({
    plans: [{ id: 'pl1', name: 'Or', periodPrice: '39', commitmentMonths: 12, offPeakOnly: true, benefit: 'INCLUDED', discountPercent: null, dailyCap: null, weeklyCap: null, sportKeys: ['padel'] }],
    packages: [], onlinePurchase: false,
  } as never);
  mocked.getClubSponsors.mockResolvedValue([{ id: 's1', name: 'Head', logoUrl: '/l.png', linkUrl: null, offerText: null, offerCode: null, offerUntil: null, pinned: false, sortOrder: 0, isActive: true, createdAt: '' }] as never);
};

describe('ClubHouse', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuth = { token: null, clubId: null, ready: true };
    mocked.getClubAnnouncements.mockResolvedValue([]);
    mocked.getClubSponsors.mockResolvedValue([]);
    mocked.getClubTournaments.mockResolvedValue([]);
    mocked.getClubEvents.mockResolvedValue([]);
    mocked.getMyReservations.mockResolvedValue([]);
    mocked.getOpenMatches.mockResolvedValue([]);
    mocked.getClubPresentation.mockResolvedValue(null as never);
    mocked.getClubOffers.mockResolvedValue(null as never);
    mocked.getMyClubSubscriptions.mockResolvedValue([]);
  });

  // Le classement du club a sa page depuis le 2026-08-11 ; le Club-house en est l'une des
  // trois portes. Le podium « Top du mois » qui la surplombait a été retiré le même jour :
  // la porte ne dépend plus que du réglage de niveau et de la présence d'un compte.
  describe('porte vers le classement', () => {
    it('membre connecté : le lien mène à /classement', async () => {
      mockAuth = { token: 't', clubId: null, ready: true };
      fullSections();
      wrapWith(({ ...(club as unknown as Record<string, unknown>), clubSports: [{ sport: { key: 'padel', name: 'Padel' } }] }) as never);
      const lien = await screen.findByRole('link', { name: /Classement du club/i });
      expect(lien).toHaveAttribute('href', '/classement');
    });

    it('visiteur anonyme : pas de porte (la page exige un compte)', async () => {
      mockAuth = { token: null, clubId: null, ready: true };
      fullSections();
      wrap();
      await waitFor(() => expect(mocked.getClubEvents).toHaveBeenCalled());
      expect(screen.queryByRole('link', { name: /Classement du club/i })).toBeNull();
    });

    it('club à niveau désactivé : pas de porte non plus', async () => {
      mockAuth = { token: 't', clubId: null, ready: true };
      fullSections();
      wrapWith(({ ...(club as unknown as Record<string, unknown>), levelSystemEnabled: false }) as never);
      await waitFor(() => expect(screen.getByTestId('sec-matches')).toBeInTheDocument());
      expect(screen.queryByRole('link', { name: /Classement du club/i })).toBeNull();
    });
  });

  describe('club à niveau désactivé', () => {
    const clubNoLevel = () => ({ ...(club as unknown as Record<string, unknown>), levelSystemEnabled: false }) as never;

    // Décision produit (2026-08-05) : les matchs DÉJÀ saisis finissent leur cycle. Le cron
    // les validera d'office sous 72 h et le PlayerRating est global au joueur (pas de clubId) —
    // masquer l'écran de confirmation appliquerait un score jamais contestable. Le bloc rend
    // `null` à vide, il s'efface donc seul. « À saisir » disparaît, lui : créer un match neuf
    // est refusé côté serveur (LEVEL_SYSTEM_DISABLED).
    it('« Résultats à confirmer » survit, « à saisir » disparaît', async () => {
      mockAuth = { token: 'tok', clubId: 'c1', ready: true };
      wrapWith(clubNoLevel());
      expect(await screen.findByTestId('results-to-confirm')).toBeInTheDocument();
      expect(screen.queryByTestId('results-to-record')).not.toBeInTheDocument();
    });

    // Un club sans classement n'a plus AUCUNE section de niveau (le podium est parti, la porte
    // est éteinte) : la page doit retomber sur son état vide, pas rester blanche.
    it('sans autre contenu, retombe sur l’état vide', async () => {
      mockAuth = { token: 't', clubId: null, ready: true };
      await act(async () => { wrapWith(clubNoLevel()); });
      expect(screen.getByText(/Pas d'informations pour le moment/)).toBeInTheDocument();
    });
  });

  it('annonces → kiosque « À la une » : toutes les diapos dans le défileur, l épinglée en tête', async () => {
    mocked.getClubAnnouncements.mockResolvedValue([pinned, regular] as never);
    wrap();
    expect(await screen.findByText('Tournoi interne')).toBeInTheDocument();
    expect(screen.getByTestId('clubhouse-kiosk')).toHaveTextContent('Tournoi interne');
    // Le kiosque se balaie : les diapos sont toutes montées, dans l'ordre de l'API.
    const rail = document.querySelector('.kio-rail') as HTMLElement;
    expect(rail.children).toHaveLength(2);
    expect(rail.children[0]).toHaveTextContent('Tournoi interne');
    expect(rail.children[1]).toHaveTextContent('Créneaux du matin');
    expect(screen.getAllByRole('button', { name: /Annonce \d sur 2/ })).toHaveLength(2);
  });

  it('aucune annonce → kiosque avec l accroche générique', async () => {
    wrap();
    await waitFor(() => expect(mocked.getClubAnnouncements).toHaveBeenCalled());
    expect(screen.getByTestId('clubhouse-kiosk')).toHaveTextContent('Réservez, jouez, retrouvez-vous.');
  });

  it('annonce expirée → exclue du kiosque ; annonce à image = diapo, pas hors kiosque', async () => {
    const expired = { ...regular, id: 'a3', title: 'Expirée', validUntil: '2020-01-01T23:59:59.999Z' };
    const withImage = { ...regular, id: 'a4', title: 'Affiche', imageUrl: '/uploads/announcements/x.jpg' };
    mocked.getClubAnnouncements.mockResolvedValue([regular, expired, withImage] as never);
    wrap();
    expect(await screen.findByText('Créneaux du matin')).toBeInTheDocument();
    expect(screen.queryByText('Expirée')).not.toBeInTheDocument();
    // withImage est la 2e diapo du kiosque (2 segments : regular + withImage), et n'a
    // aucune surface à part sur la page.
    expect(screen.getByRole('button', { name: 'Annonce 2 sur 2' })).toBeInTheDocument();
    expect(screen.getByTestId('clubhouse-kiosk')).toHaveTextContent('Affiche');
  });

  it('tournoi publié à venir → bloc « Prochains events »', async () => {
    mocked.getClubTournaments.mockResolvedValue([{
      id: 't1', name: 'P100 Messieurs', category: 'P100', gender: 'MEN', startTime: new Date(Date.now() + 7 * 86400e3).toISOString(),
      status: 'PUBLISHED', maxTeams: 16, confirmedCount: 14, waitlistCount: 0,
    }] as never);
    wrap();
    expect(await screen.findByText('P100 Messieurs')).toBeInTheDocument();
    expect(screen.getByText('Prochains events')).toBeInTheDocument();
    expect(screen.getByText('Plus que 2 places')).toBeInTheDocument();
  });

  it('animation publiée à venir → fusionnée dans « Prochains events »', async () => {
    mocked.getClubEvents.mockResolvedValue([{
      id: 'e1', name: 'Mêlée du vendredi', kind: 'MELEE', startTime: new Date(Date.now() + 2 * 86400e3).toISOString(),
      status: 'PUBLISHED', capacity: 12, confirmedCount: 4, waitlistCount: 0,
    }] as never);
    wrap();
    expect(await screen.findByText('Mêlée du vendredi')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Mêlée du vendredi'));
    expect(routerPush).toHaveBeenCalledWith('/events/e1');
  });

  it('visiteur : parties en tête, Le club AVANT les offres, partenaires en dernier', async () => {
    fullSections();
    wrap();
    await waitFor(() => expect(screen.getByTestId('sec-club')).toBeInTheDocument());
    const ids = screen.getAllByTestId(/^sec-/).map((el) => el.getAttribute('data-testid'));
    expect(ids.indexOf('sec-matches')).toBe(0);
    expect(ids.indexOf('sec-club')).toBeLessThan(ids.indexOf('sec-offers'));
    expect(ids.indexOf('sec-sponsors')).toBe(ids.length - 1);
  });

  it('membre : parties en tête, les offres AVANT Le club (ordre inverse du visiteur)', async () => {
    mockAuth = { token: 't', clubId: null, ready: true };
    fullSections();
    wrap();
    await waitFor(() => expect(screen.getByTestId('sec-club')).toBeInTheDocument());
    const ids = screen.getAllByTestId(/^sec-/).map((el) => el.getAttribute('data-testid'));
    expect(ids.indexOf('sec-matches')).toBe(0);
    expect(ids.indexOf('sec-offers')).toBeLessThan(ids.indexOf('sec-club'));
  });

  it('kiosque : par défaut (config null) rendu en tête, avant les sections', async () => {
    fullSections();
    wrapWith(clubWith(null));
    await waitFor(() => expect(screen.getByTestId('sec-matches')).toBeInTheDocument());
    const kiosk = screen.getByTestId('clubhouse-kiosk');
    const matches = screen.getByTestId('sec-matches');
    // eslint-disable-next-line no-bitwise
    expect(kiosk.compareDocumentPosition(matches) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('kiosque : déplacé après « Ça joue bientôt » → rendu à sa position', async () => {
    fullSections();
    wrapWith(clubWith([
      { key: 'matches', visible: true }, { key: 'kiosk', visible: true }, { key: 'events', visible: true },
      { key: 'reservations', visible: true }, { key: 'ranking', visible: true }, { key: 'offers', visible: true },
      { key: 'clubCard', visible: true }, { key: 'sponsors', visible: true },
    ]));
    await waitFor(() => expect(screen.getByTestId('sec-matches')).toBeInTheDocument());
    const matches = screen.getByTestId('sec-matches');
    const kiosk = screen.getByTestId('clubhouse-kiosk');
    // eslint-disable-next-line no-bitwise
    expect(matches.compareDocumentPosition(kiosk) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('kiosque : section masquée → pas rendu du tout (même avec des annonces)', async () => {
    mocked.getClubAnnouncements.mockResolvedValue([regular] as never);
    wrapWith(clubWith([
      { key: 'kiosk', visible: false },
      { key: 'matches', visible: true },
    ]));
    await waitFor(() => expect(mocked.getClubAnnouncements).toHaveBeenCalled());
    expect(screen.queryByTestId('clubhouse-kiosk')).not.toBeInTheDocument();
    // Les annonces existent mais ne s'affichent nulle part : l'état vide doit prendre le relais
    // (sinon la page est totalement blanche).
    expect(await screen.findByText(/Pas d'informations pour le moment/)).toBeInTheDocument();
  });

  it('membre : carte « Votre agenda » (tuile-date), une ligne mène sur l entrée dans Mon agenda', async () => {
    mockAuth = { token: 't', clubId: null, ready: true };
    mocked.getMyReservations.mockResolvedValue([{
      id: 'r1', status: 'CONFIRMED', viewerIsOrganizer: true,
      startTime: new Date(Date.now() + 24 * 3600e3).toISOString(),
      endTime: new Date(Date.now() + 25.5 * 3600e3).toISOString(),
      resource: { name: 'Padel int 1', club: { slug: 'demo', name: 'Club Démo', timezone: 'Europe/Paris' } },
    }] as never);
    wrap();
    expect(await screen.findByText('Votre agenda')).toBeInTheDocument();
    // Plus de raccourci d'annulation inline : même une réservation dont on est titulaire
    // n'est qu'un lien vers son entrée dans Mon agenda (l'annulation s'y fait).
    expect(screen.getByRole('link', { name: /Padel int 1/ }).getAttribute('href')).toContain('/me/reservations?resa=r1');
  });

  it('la carte d agenda porte aussi les tournois du joueur, plus seulement les réservations', async () => {
    mockAuth = { token: 't', clubId: null, ready: true };
    mocked.getMyReservations.mockResolvedValue([] as never);
    mocked.getMyTournaments.mockResolvedValue([{
      id: 'reg-1', status: 'CONFIRMED',
      tournament: {
        id: 't-1', name: 'Open de printemps', status: 'PUBLISHED',
        startTime: new Date(Date.now() + 48 * 3600e3).toISOString(), endTime: null,
        category: 'P100', gender: 'MEN',
        club: { slug: 'demo', name: 'Club Démo', timezone: 'Europe/Paris' },
      },
    }] as never);
    wrap();
    expect(await screen.findByText('Open de printemps')).toBeInTheDocument();
  });

  it('une partie rejointe (non titulaire) mène aussi sur son entrée dans Mon agenda', async () => {
    mockAuth = { token: 't', clubId: null, ready: true };
    mocked.getMyReservations.mockResolvedValue([{
      id: 'r-joined', status: 'CONFIRMED', viewerIsOrganizer: false,
      startTime: new Date(Date.now() + 24 * 3600e3).toISOString(),
      endTime: new Date(Date.now() + 25.5 * 3600e3).toISOString(),
      resource: { name: 'Padel int 2', club: { slug: 'demo', name: 'Club Démo', timezone: 'Europe/Paris' } },
    }] as never);
    wrap();
    await screen.findByText('Votre agenda');
    expect(screen.getByRole('link', { name: /Padel int 2/ }).getAttribute('href')).toContain('/me/reservations?resa=r-joined');
  });

  it('masquer « Prochains events » n\'affecte pas « Vos réservations » (et saute son fetch)', async () => {
    mockAuth = { token: 't', clubId: null, ready: true };
    mocked.getClubTournaments.mockResolvedValue([{
      id: 't1', name: 'P100 Messieurs', category: 'P100', gender: 'MEN', startTime: new Date(Date.now() + 7 * 86400e3).toISOString(),
      status: 'PUBLISHED', maxTeams: 16, confirmedCount: 14, waitlistCount: 0,
    }] as never);
    mocked.getMyReservations.mockResolvedValue([{
      id: 'r1', status: 'CONFIRMED', viewerIsOrganizer: true,
      startTime: new Date(Date.now() + 24 * 3600e3).toISOString(),
      endTime: new Date(Date.now() + 25.5 * 3600e3).toISOString(),
      resource: { name: 'Padel int 1', club: { slug: 'demo', name: 'Club Démo', timezone: 'Europe/Paris' } },
    }] as never);
    wrapWith(clubWith([{ key: 'events', visible: false }, { key: 'reservations', visible: true }]));
    expect(await screen.findByText('Votre agenda')).toBeInTheDocument();
    expect(screen.queryByText('Prochains events')).not.toBeInTheDocument();
    expect(mocked.getClubTournaments).not.toHaveBeenCalled();
    expect(mocked.getClubEvents).not.toHaveBeenCalled();
  });

  it('masquer « Vos réservations » n\'affecte pas « Prochains events » (et saute son fetch)', async () => {
    mockAuth = { token: 't', clubId: null, ready: true };
    mocked.getClubTournaments.mockResolvedValue([{
      id: 't1', name: 'P100 Messieurs', category: 'P100', gender: 'MEN', startTime: new Date(Date.now() + 7 * 86400e3).toISOString(),
      status: 'PUBLISHED', maxTeams: 16, confirmedCount: 14, waitlistCount: 0,
    }] as never);
    wrapWith(clubWith([{ key: 'events', visible: true }, { key: 'reservations', visible: false }]));
    expect(await screen.findByText('Prochains events')).toBeInTheDocument();
    expect(screen.queryByText('Votre agenda')).not.toBeInTheDocument();
    expect(mocked.getMyReservations).not.toHaveBeenCalled();
  });

  it('anonyme : les parties ouvertes se chargent sans token', async () => {
    fullSections();
    wrap();
    await waitFor(() => expect(mocked.getOpenMatches).toHaveBeenCalledWith('demo', undefined));
  });

  it('config custom : ordre appliqué, section masquée absente et fetch sauté', async () => {
    fullSections();
    wrapWith(clubWith([
      { key: 'offers', visible: true },
      { key: 'clubCard', visible: true },
      { key: 'matches', visible: false },
      { key: 'events', visible: true },
      { key: 'reservations', visible: true },
      { key: 'sponsors', visible: true },
    ]));
    await waitFor(() => expect(screen.getByTestId('sec-club')).toBeInTheDocument());
    const ids = screen.getAllByTestId(/^sec-/).map((el) => el.getAttribute('data-testid'));
    expect(ids.indexOf('sec-offers')).toBeLessThan(ids.indexOf('sec-club'));
    expect(screen.queryByTestId('sec-matches')).not.toBeInTheDocument();
    expect(mocked.getOpenMatches).not.toHaveBeenCalled();
  });

  it('config custom : sponsors peut être réordonné (pas seulement en dernier)', async () => {
    fullSections();
    wrapWith(clubWith([
      { key: 'sponsors', visible: true },
      { key: 'matches', visible: true },
      { key: 'events', visible: true },
      { key: 'reservations', visible: true },
      { key: 'ranking', visible: true },
      { key: 'offers', visible: true },
      { key: 'clubCard', visible: true },
    ]));
    await waitFor(() => expect(screen.getByTestId('sec-sponsors')).toBeInTheDocument());
    const ids = screen.getAllByTestId(/^sec-/).map((el) => el.getAttribute('data-testid'));
    expect(ids[0]).toBe('sec-sponsors');
  });

  it('sponsors masqués : rivière absente, fetch sponsors sauté ; clés manquantes complétées visibles', async () => {
    fullSections();
    wrapWith(clubWith([{ key: 'sponsors', visible: false }]));
    await waitFor(() => expect(screen.getByTestId('sec-club')).toBeInTheDocument());
    expect(screen.queryByTestId('sec-sponsors')).not.toBeInTheDocument();
    expect(mocked.getClubSponsors).not.toHaveBeenCalled();
  });

  it('aucune annonce ni section → kiosque accroche + « Pas d\'informations »', async () => {
    // act async : les fetchs mockés (tous vides) se résolvent AVANT l'assertion.
    await act(async () => { wrap(); });
    expect(screen.getByText(/Pas d'informations pour le moment/)).toBeInTheDocument();
    expect(screen.getByTestId('clubhouse-kiosk')).toHaveTextContent('Réservez, jouez, retrouvez-vous.');
  });
});
