import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { OpenMatches } from '../../../components/match/OpenMatches';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

const replaceMock = jest.fn();
jest.mock('next/navigation', () => ({
  usePathname: () => '/parties',
  useRouter: () => ({ push: jest.fn(), replace: replaceMock, back: jest.fn() }),
}));
jest.mock('../../../lib/api', () => ({
  assetUrl: (p: string | null) => p,
  notificationsStreamUrl: () => 'http://x/stream',
  chatStreamUrl: () => 'http://x/stream',
  api: {
    getMyMemberships: jest.fn().mockResolvedValue([]),
    // Chargé au montage par ProfileMenu (info-bulle d'identité dans le header) ; menu jamais ouvert ici.
    getMyProfile:     jest.fn().mockResolvedValue({ id: 'u1', firstName: 'Test', lastName: 'User', email: 'test@palova.fr', avatarUrl: null }),
    getMyClubs:       jest.fn().mockResolvedValue([]),
    getMyRating:      jest.fn().mockResolvedValue(null),
    // Classement du club, en pied de page depuis le 2026-08-11 (il a quitté « Mon profil ›
    // Niveau », qui n'en garde que ma place).
    getClubLeaderboard: jest.fn().mockResolvedValue({
      sport: 'padel', entries: [],
      me: { optedIn: true, ranked: false, rank: null, level: null, matchesPlayed: 0, matchesToGo: 0 },
    }),
    getOpenMatches:   jest.fn(),
    // Vue « Mes matchs » (résultats) intégrée à /parties.
    getMyMatches:     jest.fn().mockResolvedValue([]),
    // Prompt « Résultat à saisir » (ResultsToRecord), monté sur les vues parties + matchs.
    getMatchesToRecord: jest.fn().mockResolvedValue([]),
    getMatchesToConfirm: jest.fn().mockResolvedValue([]),
    joinOpenMatch:    jest.fn().mockResolvedValue({ id: 'm1' }),
    // Soldes prépayés du viewer sur le club — 3ᵉ avenue de règlement (JoinMatchSheet).
    getMyClubPackages: jest.fn().mockResolvedValue([]),
    createStripeIntent: jest.fn().mockResolvedValue({ clientSecret: 'secret', type: 'payment', stripeAccountId: 'acct_1', customerSessionClientSecret: null }),
    confirmParticipantPayment: jest.fn().mockResolvedValue({ ok: true }),
    leaveOpenMatch:   jest.fn().mockResolvedValue({ id: 'm1' }),
    removeOpenMatchPlayer: jest.fn().mockResolvedValue({ id: 'm1' }),
    searchClubMembers: jest.fn().mockResolvedValue([]),
    addOpenMatchPlayer: jest.fn().mockResolvedValue({ id: 'm1' }),
    setOpenMatchTeams: jest.fn().mockResolvedValue({ id: 'm1' }),
    recordMatchResult: jest.fn().mockResolvedValue({ id: 'mr1', status: 'PENDING' }),
    getChatMessages:  jest.fn().mockResolvedValue({
      messages: [], canWrite: true, canModerate: false, resourceName: 'Terrain 1', startTime: new Date().toISOString(), timezone: 'Europe/Paris',
    }),
    postChatMessage:  jest.fn(),
    deleteChatMessage: jest.fn(),
    markInboxRead: jest.fn().mockResolvedValue({ ok: true }),
    // consommé par ClubNav (badge 💬 Messages du header)
    getInboxUnread: jest.fn().mockResolvedValue({ count: 0 }),
    // Chargé par OpenMatches pour la preuve sociale (anneau ami).
    listFollowing: jest.fn().mockResolvedValue([]),
    // Chargé par FriendsQuickRow (monté via AddPlayerSheet dans le flux d'ajout de joueur).
    listClubFriends: jest.fn().mockResolvedValue([]),
    // Alertes de parties ouvertes (bouton + chips sur /parties).
    listMyMatchAlerts: jest.fn().mockResolvedValue([]),
    createMatchAlert: jest.fn(),
    deleteMatchAlert: jest.fn(),
    // consommés par ClubNav (badge « à venir » = réservations + tournois + events + cours)
    getMyReservations: jest.fn().mockResolvedValue([]),
    getMyTournaments: jest.fn().mockResolvedValue([]),
    getMyEvents: jest.fn().mockResolvedValue([]),
    getMyLessons: jest.fn().mockResolvedValue([]),
    // consommés par NotificationBell (intégré dans ClubNav)
    getUnreadCount: jest.fn().mockResolvedValue({ count: 0 }),
    getNotifications: jest.fn().mockResolvedValue({ items: [], nextCursor: null }),
    markNotificationRead: jest.fn().mockResolvedValue({ ok: true }),
    markAllNotificationsRead: jest.fn().mockResolvedValue({ ok: true }),
  },
}));
// Stub porteur (même motif que EventDetail.test.tsx/TournamentDetail.test.tsx) : ce fichier
// teste QUI propose quoi, pas le formulaire Stripe lui-même (StripePaymentStep.test.tsx).
jest.mock('../../../components/booking/StripePaymentStep', () => ({
  __esModule: true,
  default: ({ type, amountLabel }: { type: string; amountLabel: string }) => (
    <div data-testid="stripe-step" data-type={type} data-amount={amountLabel} />
  ),
}));
jest.mock('../../../lib/match/partiesFilterPrefs', () => ({
  loadPartiesFilterPref: jest.fn(() => null),
  savePartiesFilterPref: jest.fn(),
  loadPartiesFiltersOpenPref: jest.fn(() => true),
  savePartiesFiltersOpenPref: jest.fn(),
  loadPartiesAlertsOpenPref: jest.fn(() => false),
  savePartiesAlertsOpenPref: jest.fn(),
}));
import {
  loadPartiesFilterPref, savePartiesFilterPref, loadPartiesFiltersOpenPref, savePartiesFiltersOpenPref,
} from '../../../lib/match/partiesFilterPrefs';
const mockedLoadPref = loadPartiesFilterPref as jest.Mock;
const mockedSavePref = savePartiesFilterPref as jest.Mock;
const mockedLoadOpenPref = loadPartiesFiltersOpenPref as jest.Mock;
const mockedSaveOpenPref = savePartiesFiltersOpenPref as jest.Mock;
// EventSource n'existe pas en jsdom : stub minimal (requis par NotificationBell et OpenMatchChatSheet).
beforeAll(() => {
  (global as any).EventSource = class { onmessage: ((e: any) => void) | null = null; onerror: ((e: any) => void) | null = null; close() {} };
});
import { api } from '../../../lib/api';
const mocked = api as jest.Mocked<typeof api>;

// ⚠️ `clubSports` est OBLIGATOIRE depuis le 2026-08-23 : `levelEnabled` regarde désormais le
// padel (`clubHasPadel`) — un club sans sport noté n'affiche ni facette Niveau, ni
// Classée/Amicale, ni lien Classement — et la facette Sport se dérive de cette même liste.
const PADEL_SPORTS = [{ sport: { key: 'padel', name: 'Padel' } }];
const club = { id: 'c1', slug: 'demo', name: 'Club Démo', timezone: 'Europe/Paris', clubSports: PADEL_SPORTS } as never;
const clubTennis = { id: 'c1', slug: 'demo', name: 'Club Démo', timezone: 'Europe/Paris', clubSports: [{ sport: { key: 'tennis', name: 'Tennis' } }] } as never;
const clubMixte = {
  id: 'c1', slug: 'demo', name: 'Club Démo', timezone: 'Europe/Paris',
  clubSports: [{ sport: { key: 'padel', name: 'Padel' } }, { sport: { key: 'tennis', name: 'Tennis' } }],
} as never;
const future = new Date(Date.now() + 48 * 3600e3).toISOString();

// Fixtures du filtre « Quand » : un club à fuseau UTC DÉDIÉ à ce describe (variante locale de
// `club`, jamais réutilisée ailleurs) — élimine toute dépendance au décalage été/hiver de
// Paris et à la timezone de la machine qui exécute les tests. `inDays(n, hour)` calcule un
// jour civil UTC à `n` jours de maintenant (Date.now(), donc toujours dans le futur quelle
// que soit la date d'exécution) à l'heure UTC demandée — puisque le club est en UTC, cette
// heure EST l'heure locale du club, sans conversion à vérifier.
const clubUtc = { id: 'c1', slug: 'demo', name: 'Club Démo', timezone: 'UTC', clubSports: PADEL_SPORTS } as never;
function inDays(n: number, hour: number): string {
  const d = new Date(Date.now() + n * 86_400_000);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hour, 0, 0)).toISOString();
}

/** Ouvre la puce d'une facette avant de choisir dedans. Les filtres ne sont plus dépliés en
 *  permanence depuis le 2026-09-01 : la rangée porte six puces, une seule ouverte à la fois. */
function ouvrirFacette(nom: RegExp) {
  fireEvent.click(screen.getByRole('button', { name: nom }));
}

const match = (over: Record<string, unknown> = {}) => ({
  id: 'm1', resourceName: 'Terrain 1', startTime: future, endTime: future,
  maxPlayers: 4, spotsLeft: 2, full: false, viewerIsParticipant: false, viewerIsOrganizer: false,
  players: [{ userId: 'u-org', firstName: 'Org', lastName: 'A', avatarUrl: null, isOrganizer: true }],
  lastMessageAt: null, unreadCount: 0, messageCount: 0,
  ...over,
});

// Monte la liste avec un viewer déjà membre du club (défaut de `beforeEach` : `getMyMemberships`
// résout la membership du club courant) et niveau inconnu (`getMyRating` résout `null` par
// défaut → `inRange(null, …)` = true, jamais d'avertissement) : aucun avertissement à donner,
// seule la confirmation systématique (montant) doit encore apparaître.
function monterListeAvecViewerMembre(over: Record<string, unknown> = {}) {
  mocked.getOpenMatches.mockResolvedValue([match(over)] as never);
  return render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);
}

describe('OpenMatches', () => {
  beforeEach(() => {
    document.cookie = 'pv_auth=1; path=/';
    jest.clearAllMocks();
    mocked.getMyMemberships.mockResolvedValue([{ clubId: 'c1', slug: 'demo', isSubscriber: false, status: 'ACTIVE' }] as never);
    mockedLoadPref.mockReturnValue(null);
    mockedLoadOpenPref.mockReturnValue(true);
  });
  afterEach(() => { document.cookie = 'pv_auth=; max-age=0; path=/'; });

  it('liste les parties et permet de rejoindre', async () => {
    mocked.getOpenMatches.mockResolvedValue([match()] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    expect(await screen.findByText('Terrain 1')).toBeInTheDocument();
    expect(screen.getByText('2 places')).toBeInTheDocument();

    // org occupe (éq.1, G) → la 1re cellule libre rendue est (éq.1, D).
    fireEvent.click(screen.getAllByRole('button', { name: /Rejoindre l'équipe/ })[0]);
    // Confirmation SYSTÉMATIQUE depuis le 2026-08-08 (montant à régler) — même sans avertissement.
    fireEvent.click(await screen.findByRole('button', { name: 'Rejoindre la partie' }));
    await waitFor(() => expect(mocked.joinOpenMatch).toHaveBeenCalledWith('demo', 'm1', 'session-cookie', { team: 1, slot: 1 }, { settle: 'CLUB' }));
    // Toast de succès après l'inscription.
    expect(await screen.findByRole('dialog', { name: 'Vous êtes dans la partie' })).toBeInTheDocument();
  });

  // Montant à régler affiché dans la confirmation, même pour un membre déjà dans sa fourchette de
  // niveau (aucun avertissement à donner) — c'est le prix, pas le niveau/l'adhésion, qui justifie
  // désormais la confirmation. Pendant de Task 8 (rails), pour la page club/détail.
  it('demande confirmation avec le montant même pour un membre dans sa fourchette', async () => {
    const ecran = monterListeAvecViewerMembre({ pricePerPlayer: '6.25' });
    fireEvent.click((await ecran.findAllByRole('button', { name: /Rejoindre l'équipe/ }))[0]);

    // `JoinMatchSheet` est NOMMÉE (contrairement à l'ancien `ConfirmDialog`, anonyme) : on la
    // cible par son nom accessible, puis on vérifie titre et montant à l'intérieur (même motif
    // que OpenMatchRailCard.test.tsx).
    const dialog = await ecran.findByRole('dialog', { name: 'Rejoindre cette partie' });
    expect(within(dialog).getByText('Rejoindre cette partie')).toBeInTheDocument();
    expect(within(dialog).getByText(/6,25/)).toBeInTheDocument();
    expect(mocked.joinOpenMatch).not.toHaveBeenCalled();
  });

  it('affiche le bouton « Créer une alerte » pour un connecté, dans le panneau d\'alertes (replié par défaut)', async () => {
    mocked.getOpenMatches.mockResolvedValue([match()] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);
    await screen.findByText('Terrain 1');
    expect(screen.queryByRole('button', { name: /créer une alerte/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Alertes/ }));
    expect(await screen.findByRole('button', { name: /créer une alerte/i })).toBeInTheDocument();
  });

  it('filtre les parties amicales via les chips Toutes/Classée/Amicale', async () => {
    mocked.getOpenMatches.mockResolvedValue([
      match({ id: 'm1', resourceName: 'Terrain 1', competitive: true }),
      match({ id: 'm2', resourceName: 'Terrain 2', competitive: false }),
    ] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);
    await screen.findByText('Terrain 2');
    expect(screen.getByText('Terrain 1')).toBeInTheDocument();

    ouvrirFacette(/Type/);
    fireEvent.click(screen.getByRole('button', { name: 'Amicale' }));
    await waitFor(() => expect(screen.queryByText('Terrain 1')).not.toBeInTheDocument());
    expect(screen.getByText('Terrain 2')).toBeInTheDocument();
  });

  it('filtre par genre via les chips Tous/Féminine/Mixte', async () => {
    mocked.getOpenMatches.mockResolvedValue([
      match({ id: 'm1', resourceName: 'Terrain 1', gender: null }),
      match({ id: 'm2', resourceName: 'Terrain 2', gender: 'MIXED' }),
    ] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);
    await screen.findByText('Terrain 2');
    expect(screen.getByText('Terrain 1')).toBeInTheDocument();

    ouvrirFacette(/Genre/);
    fireEvent.click(screen.getByRole('button', { name: 'Mixte' }));
    await waitFor(() => expect(screen.queryByText('Terrain 1')).not.toBeInTheDocument());
    expect(screen.getByText('Terrain 2')).toBeInTheDocument();
  });

  it('niveau hors fourchette : avertissement, puis « Rejoindre » rejoint à la place tapée', async () => {
    mocked.getMyRating.mockResolvedValue({ level: 3 } as never);
    mocked.getOpenMatches.mockResolvedValue([match({ targetLevelMin: 6, targetLevelMax: 8 })] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    // Dès que le niveau (3) arrive, la jauge se centre toute seule sur 2–4 et MASQUE cette partie
    // 6–8 : le joueur doit élargir le filtre pour la voir. Sans attendre ce centrage, le test
    // cliquait avant ou après selon l'ordre des rendus du montage (échec aléatoire en CI, 2026-11-29).
    expect(await screen.findByText('Aucune partie ne correspond à vos filtres.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Effacer' }));

    fireEvent.click((await screen.findAllByRole('button', { name: /Rejoindre l'équipe/ }))[0]);
    expect(await screen.findByText('Rejoindre cette partie')).toBeInTheDocument();
    expect(screen.getByText('Cette partie est hors de votre fourchette de niveau.')).toBeInTheDocument();
    // Déjà membre du club par défaut dans ce fichier : pas de mention d'adhésion.
    expect(screen.queryByText(/Vous rejoignez aussi le club/)).not.toBeInTheDocument();
    expect(mocked.joinOpenMatch).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Rejoindre la partie' }));
    await waitFor(() => expect(mocked.joinOpenMatch).toHaveBeenCalledWith('demo', 'm1', 'session-cookie', { team: 1, slot: 1 }, { settle: 'CLUB' }));
    expect(await screen.findByRole('dialog', { name: 'Vous êtes dans la partie' })).toBeInTheDocument();
  });

  it('pas encore membre du club : confirmation avant de rejoindre', async () => {
    mocked.getMyMemberships.mockResolvedValue([] as never);
    mocked.getOpenMatches.mockResolvedValue([match()] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    fireEvent.click((await screen.findAllByRole('button', { name: /Rejoindre l'équipe/ }))[0]);
    expect(await screen.findByText('Rejoindre cette partie')).toBeInTheDocument();
    expect(screen.getByText('Vous rejoignez aussi le club Club Démo.')).toBeInTheDocument();
    expect(mocked.joinOpenMatch).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Rejoindre la partie' }));
    await waitFor(() => expect(mocked.joinOpenMatch).toHaveBeenCalledWith('demo', 'm1', 'session-cookie', { team: 1, slot: 1 }, { settle: 'CLUB' }));
  });

  it('ouvrir le chat, pas encore membre du club : confirmation avant', async () => {
    mocked.getMyMemberships.mockResolvedValue([] as never);
    mocked.getOpenMatches.mockResolvedValue([match()] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    fireEvent.click(await screen.findByRole('button', { name: 'Discuter' }));
    expect(await screen.findByText('Ouvrir cette discussion ?')).toBeInTheDocument();
    expect(screen.getByText('Vous rejoignez aussi le club Club Démo.')).toBeInTheDocument();
    expect(mocked.getChatMessages).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Ouvrir' }));
    // Marquer lu est désormais à la charge du corps du fil (MatchChatThread), qui se
    // charge lui-même une fois la feuille montée.
    await waitFor(() => expect(mocked.getChatMessages).toHaveBeenCalledWith('demo', 'm1', 'session-cookie'));
  });

  it('ouvrir le chat, déjà membre du club : aucune confirmation', async () => {
    mocked.getOpenMatches.mockResolvedValue([match()] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    fireEvent.click(await screen.findByRole('button', { name: 'Discuter' }));
    expect(screen.queryByText('Ouvrir cette discussion ?')).not.toBeInTheDocument();
    await waitFor(() => expect(mocked.getChatMessages).toHaveBeenCalledWith('demo', 'm1', 'session-cookie'));
  });

  it('mobile : les cartes restent en 1 colonne ; desktop : grille 2 colonnes', async () => {
    mocked.getOpenMatches.mockResolvedValue([match(), match({ id: 'm2', resourceName: 'Terrain 2' })] as never);
    const { container, unmount } = render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);
    await screen.findByText('Terrain 2');
    // matchMedia stubé (matches: false) → mobile : 1 colonne.
    expect((container.querySelector('[data-match-grid]') as HTMLElement).style.gridTemplateColumns).toBe('1fr');
    unmount();

    // Desktop : le stub renvoie matches: true pour tous les breakpoints → 2 colonnes, jamais plus.
    const prev = window.matchMedia;
    (window as any).matchMedia = (q: string) => ({
      matches: true, media: q, addEventListener: () => {}, removeEventListener: () => {},
      addListener: () => {}, removeListener: () => {}, onchange: null, dispatchEvent: () => false,
    });
    try {
      const wide = render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);
      await wide.findByText('Terrain 2');
      expect((wide.container.querySelector('[data-match-grid]') as HTMLElement).style.gridTemplateColumns).toBe('1fr 1fr');
    } finally {
      window.matchMedia = prev;
    }
  });

  it('lit le niveau PADEL (pas le sport préféré)', async () => {
    mocked.getOpenMatches.mockResolvedValue([] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);
    await waitFor(() => expect(mocked.getMyRating).toHaveBeenCalledWith('session-cookie', 'padel'));
  });

  it('affiche « Quitter » pour un participant non-organisateur', async () => {
    mocked.getOpenMatches.mockResolvedValue([match({ viewerIsParticipant: true })] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    fireEvent.click(await screen.findByRole('button', { name: /Quitter/ }));
    await waitFor(() => expect(mocked.leaveOpenMatch).toHaveBeenCalledWith('demo', 'm1', 'session-cookie'));
    // Toast de confirmation aussi au départ d'une partie.
    expect(await screen.findByText(/vous avez quitté la partie/i)).toBeInTheDocument();
  });

  it('masque les actions et affiche « Vous organisez » pour l organisateur', async () => {
    mocked.getOpenMatches.mockResolvedValue([match({ viewerIsParticipant: true, viewerIsOrganizer: true })] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    expect(await screen.findByText('Vous organisez')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Rejoindre|Quitter/ })).not.toBeInTheDocument();
  });

  it('partie complète : chip « Complet », aucune cellule ni bouton « Rejoindre »', async () => {
    mocked.getOpenMatches.mockResolvedValue([match({ full: true, spotsLeft: 0 })] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    expect(await screen.findByText('Complet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Rejoindre/ })).not.toBeInTheDocument();
  });

  it('permet à l organisateur de retirer un joueur non-organisateur', async () => {
    const players = [
      { userId: 'u-org', firstName: 'Org', lastName: 'A', avatarUrl: null, isOrganizer: true },
      { userId: 'u-emma', firstName: 'Emma', lastName: 'Bernard', avatarUrl: null, isOrganizer: false },
    ];
    mocked.getOpenMatches.mockResolvedValue([match({ viewerIsOrganizer: true, players, spotsLeft: 1 })] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    expect(await screen.findByText('Emma Bernard')).toBeInTheDocument();
    // Tap sur le joueur → feuille d'actions → « Retirer de la partie ».
    fireEvent.click(await screen.findByRole('button', { name: 'Actions pour Emma Bernard' }));
    fireEvent.click(screen.getByRole('button', { name: /Retirer de la partie/ }));
    await waitFor(() => expect(mocked.removeOpenMatchPlayer).toHaveBeenCalledWith('demo', 'm1', 'u-emma', 'session-cookie'));
  });

  it('masque le bouton « Retirer » quand le viewer n est pas l organisateur', async () => {
    const players = [
      { userId: 'u-org', firstName: 'Org', lastName: 'A', avatarUrl: null, isOrganizer: true },
      { userId: 'u-emma', firstName: 'Emma', lastName: 'Bernard', avatarUrl: null, isOrganizer: false },
    ];
    mocked.getOpenMatches.mockResolvedValue([match({ viewerIsOrganizer: false, players, spotsLeft: 1 })] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    expect(await screen.findByText('Emma Bernard')).toBeInTheDocument();
    // Viewer non-organisateur : la cellule ouvre bien la feuille (profil + message), mais elle
    // ne porte AUCUN geste d'organisation.
    fireEvent.click(await screen.findByRole('button', { name: 'Actions pour Emma Bernard' }));
    expect(screen.getByRole('link', { name: 'Voir son profil' })).toHaveAttribute('href', '/joueurs/u-emma');
    expect(screen.getByRole('button', { name: 'Envoyer un message' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Retirer de la partie/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remplacer par un autre joueur/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Passer dans l'équipe/ })).not.toBeInTheDocument();
  });

  it('permet à l organisateur d ajouter un joueur sur une place libre', async () => {
    mocked.getOpenMatches.mockResolvedValue([match({ viewerIsParticipant: true, viewerIsOrganizer: true, spotsLeft: 2 })] as never);
    (mocked.searchClubMembers as jest.Mock).mockResolvedValue([{ id: 'u-new', firstName: 'New', lastName: 'Player' }]);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    // Un « + » par place libre : le premier vise l'équipe 1 → feuille d'ajout.
    const addBtns = await screen.findAllByRole('button', { name: /Ajouter un joueur à l'équipe/ });
    fireEvent.click(addBtns[0]);
    fireEvent.click(await screen.findByRole('button', { name: /New Player/ }));
    // UN SEUL appel : la place tapée part AVEC l'ajout (2026-08-19). Le second appel
    // d'épinglage a disparu - c'est lui qui rendait la séquence fragile, et c'est ce passage de
    // la place au serveur qui lui permet de REFUSER un genre au lieu de placer l'arrivant en face.
    await waitFor(() => expect(mocked.addOpenMatchPlayer).toHaveBeenCalledWith(
      'demo', 'm1', 'u-new', 'session-cookie', { team: 1, slot: 1 }));
    expect(mocked.setOpenMatchTeams).not.toHaveBeenCalled();
  });

  // La règle du mixte s'énonce, elle ne se contourne pas : le serveur refuse la place tapée, et
  // personne n'est ajouté ailleurs (décision d'Emil, 2026-08-19).
  it('partie mixte : la place tapée refusée s affiche, sans placement de repli', async () => {
    mocked.getOpenMatches.mockResolvedValue([match({ viewerIsParticipant: true, viewerIsOrganizer: true, spotsLeft: 2 })] as never);
    (mocked.searchClubMembers as jest.Mock).mockResolvedValue([{ id: 'u-new', firstName: 'New', lastName: 'Player' }]);
    (mocked.addOpenMatchPlayer as jest.Mock).mockRejectedValue(new Error('GENDER_TEAM_FULL'));
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    const addBtns = await screen.findAllByRole('button', { name: /Ajouter un joueur à l'équipe/ });
    fireEvent.click(addBtns[0]);
    fireEvent.click(await screen.findByRole('button', { name: /New Player/ }));

    expect(await screen.findByText(/un homme et une femme par équipe/)).toBeInTheDocument();
    expect(mocked.setOpenMatchTeams).not.toHaveBeenCalled();
  });

  it('ajoute un ami via la rangée « Mes amis »', async () => {
    mocked.getOpenMatches.mockResolvedValue([match({ viewerIsParticipant: true, viewerIsOrganizer: true, spotsLeft: 2 })] as never);
    (mocked.listClubFriends as jest.Mock).mockResolvedValue([{ id: 'u-ami', firstName: 'Ami', lastName: 'X', avatarUrl: null, level: null, mutual: true }]);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);
    const addBtns = await screen.findAllByRole('button', { name: /Ajouter un joueur à l'équipe/ });
    fireEvent.click(addBtns[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Ami' }));
    await waitFor(() => expect(mocked.addOpenMatchPlayer).toHaveBeenCalledWith(
      'demo', 'm1', 'u-ami', 'session-cookie', expect.objectContaining({ team: 1 })));
  });

  it('ne montre pas « Ajouter un joueur » à un non-organisateur', async () => {
    mocked.getOpenMatches.mockResolvedValue([match({ viewerIsParticipant: true, viewerIsOrganizer: false, spotsLeft: 2 })] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);
    expect(await screen.findByText('Terrain 1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ajouter un joueur/ })).not.toBeInTheDocument();
  });

  it('rend les parties dans l\'ordre chronologique de l\'API, sans aucune section', async () => {
    const at = (h: number) => new Date(Date.now() + h * 3600e3).toISOString();
    mocked.getMyRating.mockResolvedValue({ level: 5, tier: 'Confirmé', isProvisional: false, matchesPlayed: 10, calibrated: true } as never);
    // « Court Tard » est à mon niveau exact (5 dans 5-5), « Court Tot » ne l'est pas (6-8)
    // mais reste dans la jauge par défaut 4-6. Avant, « Court Tard » remontait dans une
    // section « À votre niveau » et cassait la chronologie ; désormais l'heure prime.
    mocked.getOpenMatches.mockResolvedValue([
      match({ id: 'tot', resourceName: 'Court Tot', startTime: at(2), endTime: at(3), players: [], targetLevelMin: 6, targetLevelMax: 8 }),
      match({ id: 'tard', resourceName: 'Court Tard', startTime: at(4), endTime: at(5), players: [], targetLevelMin: 5, targetLevelMax: 5 }),
    ] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    const tot = await screen.findByText('Court Tot');
    const tard = screen.getByText('Court Tard');
    expect(tot.compareDocumentPosition(tard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByText('Court Tard')).toHaveLength(1);
    expect(screen.queryByText('À votre niveau')).not.toBeInTheDocument();
    expect(screen.queryByText('Toutes les parties')).not.toBeInTheDocument();
    expect(screen.queryByText('Complètes')).not.toBeInTheDocument();
  });

  // /parties ne liste plus mes engagements dans une section à part (ils vivent dans Mon agenda),
  // mais une partie que je joue reste IMMUNISÉE contre les filtres : la voir disparaître derrière
  // la jauge de niveau serait déroutant, et c'est elle qui alimente le bandeau de rappel.
  it('une partie rejointe reste visible même hors du filtre de niveau, sans section « Vos parties »', async () => {
    const at = (h: number) => new Date(Date.now() + h * 3600e3).toISOString();
    mocked.getMyRating.mockResolvedValue({ level: 5, tier: 'Confirmé', isProvisional: false, matchesPlayed: 10, calibrated: true } as never);
    mocked.getOpenMatches.mockResolvedValue([
      match({ id: 'mine', resourceName: 'Court Mien', startTime: at(1), endTime: at(2), players: [], viewerIsParticipant: true, targetLevelMin: 1, targetLevelMax: 2 }),
      match({ id: 'ctrl', resourceName: 'Court Controle', startTime: at(2), endTime: at(3), players: [], targetLevelMin: 1, targetLevelMax: 2 }),
      match({ id: 'reco', resourceName: 'Court Reco', startTime: at(4), endTime: at(5), players: [], targetLevelMin: 5, targetLevelMax: 5 }),
    ] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    await screen.findByText('Court Mien');
    // Le filtre par défaut (±1 autour de 5) masque le contrôle non rejoint…
    await waitFor(() => expect(screen.queryByText('Court Controle')).not.toBeInTheDocument());
    // …mais la partie rejointe reste là, une seule fois.
    expect(screen.getAllByText('Court Mien')).toHaveLength(1);
    expect(screen.queryByText('Vos parties')).not.toBeInTheDocument();
    expect(screen.getByText('Court Reco')).toBeInTheDocument();
  });

  it('bandeau de rappel pour ma partie du jour, avec lien vers Mon agenda', async () => {
    const at = (h: number) => new Date(Date.now() + h * 3600e3).toISOString();
    mocked.getOpenMatches.mockResolvedValue([
      match({ id: 'mine', resourceName: 'Court Mien', startTime: at(2), endTime: at(3), players: [], viewerIsParticipant: true }),
    ] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    const banner = await screen.findByText(/Vous jouez (aujourd'hui|demain) à/);
    expect(banner.closest('a')).toHaveAttribute('href', '/me/reservations');
  });

  it('pas de bandeau quand aucune de mes parties n est aujourd hui ou demain', async () => {
    const at = (h: number) => new Date(Date.now() + h * 3600e3).toISOString();
    mocked.getOpenMatches.mockResolvedValue([
      match({ id: 'mine', resourceName: 'Court Mien', startTime: at(96), endTime: at(97), players: [], viewerIsParticipant: true }),
    ] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    await screen.findByText('Court Mien');
    // Motif du BANDEAU (« Vous jouez demain à 19h00 · … ») : la carte, elle, porte désormais
    // toujours son fanion « Vous jouez » — un /Vous jouez/ nu ne testerait plus le bandeau.
    expect(screen.queryByText(/Vous jouez (aujourd'hui|demain) à/)).not.toBeInTheDocument();
  });

  it('une partie complète est rendue en ligne, à sa place chronologique', async () => {
    const at = (h: number) => new Date(Date.now() + h * 3600e3).toISOString();
    mocked.getOpenMatches.mockResolvedValue([
      match({ id: 'plein', resourceName: 'Court Plein', startTime: at(1), endTime: at(2), players: [], full: true, spotsLeft: 0 }),
      match({ id: 'libre', resourceName: 'Court Libre', startTime: at(2), endTime: at(3), players: [] }),
    ] as never);
    const { container } = render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    const plein = await screen.findByText('Court Plein');
    const libre = screen.getByText('Court Libre');
    // La complète garde sa place chronologique (avant la libre) au lieu d'être reléguée.
    expect(plein.compareDocumentPosition(libre) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('Complet')).toBeInTheDocument();
    expect(screen.queryByText('Complètes')).not.toBeInTheDocument();
    expect(container.querySelector('[data-full-grid]')).toBeNull();
    // Une seule grille pour toute la liste.
    expect(container.querySelectorAll('[data-match-grid]')).toHaveLength(1);
  });

  it('limite la liste à 12 cartes et révèle le reste via « Charger plus »', async () => {
    const at = (h: number) => new Date(Date.now() + h * 3600e3).toISOString();
    mocked.getOpenMatches.mockResolvedValue(
      Array.from({ length: 15 }, (_, i) =>
        match({ id: `m${i}`, resourceName: `Terrain ${i}`, startTime: at(i + 1), endTime: at(i + 2), players: [] })) as never,
    );
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    await screen.findByText('Terrain 0');
    expect(screen.getByText('Terrain 11')).toBeInTheDocument();
    expect(screen.queryByText('Terrain 12')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Charger plus' }));
    expect(await screen.findByText('Terrain 14')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Charger plus' })).not.toBeInTheDocument();
  });

  it('une partie complète où JE joue reste visible dans la liste', async () => {
    const at = (h: number) => new Date(Date.now() + h * 3600e3).toISOString();
    mocked.getOpenMatches.mockResolvedValue([
      match({ id: 'mine', resourceName: 'Court Mien', startTime: at(1), endTime: at(2), players: [], viewerIsParticipant: true, full: true, spotsLeft: 0 }),
    ] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    expect(await screen.findByText('Court Mien')).toBeInTheDocument();
    expect(screen.queryByText('Complètes')).not.toBeInTheDocument();
  });

  it('facette « Places libres » : masque les complètes, sauf celle où JE joue', async () => {
    const at = (h: number) => new Date(Date.now() + h * 3600e3).toISOString();
    mocked.getOpenMatches.mockResolvedValue([
      match({ id: 'plein', resourceName: 'Court Plein', startTime: at(1), endTime: at(2), players: [], full: true, spotsLeft: 0 }),
      match({ id: 'mien', resourceName: 'Court Mien', startTime: at(2), endTime: at(3), players: [], full: true, spotsLeft: 0, viewerIsParticipant: true }),
      match({ id: 'libre', resourceName: 'Court Libre', startTime: at(3), endTime: at(4), players: [] }),
    ] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    await screen.findByText('Court Plein');
    ouvrirFacette(/Places/);
    fireEvent.click(screen.getByRole('button', { name: 'Places libres' }));

    await waitFor(() => expect(screen.queryByText('Court Plein')).not.toBeInTheDocument());
    expect(screen.getByText('Court Libre')).toBeInTheDocument();
    // Immunité `mine` : une partie complète que je joue n'est jamais masquée par un filtre.
    expect(screen.getByText('Court Mien')).toBeInTheDocument();
    // Le choix est mémorisé avec les 3 autres filtres.
    expect(mockedSavePref).toHaveBeenCalledWith(expect.objectContaining({ availability: 'free' }), 'club');
  });

  it('relit la facette Disponibilité mémorisée au montage', async () => {
    const at = (h: number) => new Date(Date.now() + h * 3600e3).toISOString();
    mockedLoadPref.mockReturnValue({ fMin: 1, fMax: 8, kindFilter: 'all', genderFilter: 'all', availability: 'free' });
    mocked.getOpenMatches.mockResolvedValue([
      match({ id: 'plein', resourceName: 'Court Plein', startTime: at(1), endTime: at(2), players: [], full: true, spotsLeft: 0 }),
      match({ id: 'libre', resourceName: 'Court Libre', startTime: at(2), endTime: at(3), players: [] }),
    ] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    expect(await screen.findByText('Court Libre')).toBeInTheDocument();
    expect(screen.queryByText('Court Plein')).not.toBeInTheDocument();
  });

  it('cliquer « Discuter » (connecté) ouvre la feuille de chat', async () => {
    mocked.getOpenMatches.mockResolvedValue([match()] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    fireEvent.click(await screen.findByRole('button', { name: /Discuter/ }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('cliquer « Discuter » ouvre la feuille, qui charge et marque le fil lu', async () => {
    mocked.getOpenMatches.mockResolvedValue([match()] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    fireEvent.click(await screen.findByRole('button', { name: /Discuter/ }));
    await waitFor(() => expect(mocked.getChatMessages).toHaveBeenCalledWith('demo', 'm1', 'session-cookie'));
    await waitFor(() => expect(mocked.markInboxRead).toHaveBeenCalledWith('match', 'm1', 'session-cookie'));
  });

  it('anonyme : affiche la liste, charge sans token, et taper une place libre ouvre le prompt d\'auth', async () => {
    document.cookie = 'pv_auth=; max-age=0; path=/'; // pas de session
    mocked.getOpenMatches.mockResolvedValue([match()] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    expect(await screen.findByText('Terrain 1')).toBeInTheDocument();
    await waitFor(() => expect(mocked.getOpenMatches).toHaveBeenCalledWith('demo', undefined));

    fireEvent.click(screen.getAllByRole('button', { name: /Rejoindre l'équipe/ })[0]);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(mocked.joinOpenMatch).not.toHaveBeenCalled();
  });

  const myMatch = {
    matchId: 'mm1', reservationId: 'r1', status: 'PENDING',
    sets: [[6, 4]] as [number, number][],
    playedAt: '2026-06-20T16:30:00Z', winningTeam: 1, myTeam: 2,
    myConfirmation: 'PENDING', ratingAfter: null, needsMyConfirmation: false, commentCount: 0,
    club: { name: 'Club Démo' }, sport: { name: 'Padel' }, resource: { name: 'Terrain 1' },
    players: [
      { userId: 'u1', team: 2, firstName: 'Emil', lastName: 'Norvilede', isMe: true },
      { userId: 'u2', team: 2, firstName: 'Marie', lastName: 'Durand', isMe: false },
      { userId: 'u3', team: 1, firstName: 'Paul', lastName: 'Roy', isMe: false },
      { userId: 'u4', team: 1, firstName: 'Lea', lastName: 'Martin', isMe: false },
    ],
  };

  // « Mes matchs », mes stats perso ET le classement du club ont quitté /parties (Mon agenda,
  // Mon profil › Niveau) : la page ne porte plus que la découverte, sans onglet.
  it('pas de Segmented ni d onglet Classement/Mes matchs/Stats', async () => {
    mocked.getOpenMatches.mockResolvedValue([] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    await screen.findByText('Parties ouvertes');
    expect(screen.queryByRole('button', { name: 'Parties' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Classement' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mes matchs' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Stats' })).not.toBeInTheDocument();
  });

  // ⚠️ Le classement a sa page depuis le 2026-08-11. Il a été essayé en onglet d'ici, puis
  // déplié en pied de cette liste : à chaque fois une table de N joueurs dans une page qui
  // avait déjà son sujet. Ici, une PORTE — pas la liste.
  it('mène au classement du club sans en dérouler la liste', async () => {
    mocked.getOpenMatches.mockResolvedValue([] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);
    const lien = await screen.findByRole('link', { name: /Classement du club/i });
    expect(lien).toHaveAttribute('href', '/classement');
    expect(screen.queryByTestId('lb-name')).toBeNull();
    expect(mocked.getClubLeaderboard).not.toHaveBeenCalled();
  });

  it('visiteur anonyme : pas de porte vers le classement (elle exige un compte)', async () => {
    document.cookie = 'pv_auth=; max-age=0; path=/';
    mocked.getOpenMatches.mockResolvedValue([] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);
    await screen.findByText('Aucune partie ouverte pour le moment.');
    expect(screen.queryByRole('link', { name: /Classement du club/i })).toBeNull();
  });

  it('un échec réseau affiche un message distinct de « aucune partie » + un bouton Réessayer', async () => {
    // ⚠️ `mockRejectedValue`, PAS `…Once` : depuis que la fixture porte `clubSports`, ClubNav
    // affiche l'onglet Parties et son badge appelle lui aussi `getOpenMatches` — un `Once`
    // était consommé par le badge, et la liste recevait une réponse valide.
    mocked.getOpenMatches.mockRejectedValue(new Error('network'));
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    await screen.findByText(/impossible de charger les parties/i);
    expect(screen.queryByText('Aucune partie ouverte pour le moment.')).not.toBeInTheDocument();

    mocked.getOpenMatches.mockResolvedValue([] as never);
    fireEvent.click(screen.getByRole('button', { name: /réessayer/i }));
    await screen.findByText('Aucune partie ouverte pour le moment.');
  });

  it('deeplink ?vue=matchs : redirige vers l onglet Matchs de Mon agenda (vieux liens)', async () => {
    window.history.replaceState(null, '', '/parties?vue=matchs');
    try {
      mocked.getOpenMatches.mockResolvedValue([] as never);
      render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

      // `replace` et non `push` : sinon le bouton retour reboucle sur la page qui redirige.
      await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/me/reservations?vue=matchs'));
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });

  it('restaure les filtres mémorisés au montage et remplace l’auto-centrage niveau', async () => {
    mockedLoadPref.mockReturnValue({ fMin: 2, fMax: 4, kindFilter: 'friendly', genderFilter: 'WOMEN' });
    // Sans préférence stockée, le niveau 7 aurait auto-centré la fourchette sur 6-8.
    mocked.getMyRating.mockResolvedValue({ level: 7 } as never);
    mocked.getOpenMatches.mockResolvedValue([
      match({ id: 'm1', resourceName: 'Terrain 1', competitive: false, gender: 'WOMEN', targetLevelMin: 2, targetLevelMax: 4 }),
      match({ id: 'm2', resourceName: 'Terrain 2', competitive: true, gender: null }),
    ] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);

    // Terrain 1 : dans la fourchette restaurée (2-4), pas dans l'auto-centrage (6-8) → visible
    // seulement si la préférence a bien primé. Terrain 2 : exclu par type + genre restaurés.
    expect(await screen.findByText('Terrain 1')).toBeInTheDocument();
    expect(screen.queryByText('Terrain 2')).not.toBeInTheDocument();
  });

  it('mémorise le choix manuel de type de partie et de genre', async () => {
    mocked.getOpenMatches.mockResolvedValue([match()] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);
    await screen.findByText('Terrain 1');
    mockedSavePref.mockClear(); // ignore un éventuel appel lié au montage

    ouvrirFacette(/Type/);
    fireEvent.click(screen.getByRole('button', { name: 'Amicale' }));
    await waitFor(() => expect(mockedSavePref).toHaveBeenCalledWith(
      expect.objectContaining({ kindFilter: 'friendly', genderFilter: 'all' }), 'club',
    ));

    ouvrirFacette(/Genre/);
    fireEvent.click(screen.getByRole('button', { name: 'Mixte' }));
    await waitFor(() => expect(mockedSavePref).toHaveBeenLastCalledWith(
      expect.objectContaining({ kindFilter: 'friendly', genderFilter: 'MIXED' }), 'club',
    ));
  });

  it('n’enregistre rien tant qu’aucun filtre n’a été choisi manuellement (l’auto-centrage niveau n’est pas une préférence)', async () => {
    mocked.getMyRating.mockResolvedValue({ level: 5 } as never);
    mocked.getOpenMatches.mockResolvedValue([match()] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);
    await screen.findByText('Terrain 1');
    expect(mockedSavePref).not.toHaveBeenCalled();
  });

  // Le bouton « ⚙ Filtres » (et son tiroir ouvert/fermé) a disparu de /parties le 2026-09-01 :
  // la rangée de puces EST l'état, toujours visible. « Alertes » reste (autre bouton, autre
  // objet — un abonnement à notification, pas un filtre de la liste).
  it('plus de bouton « Filtres » sur /parties, mais le bouton « Alertes » reste', async () => {
    mocked.getOpenMatches.mockResolvedValue([match()] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);
    await screen.findByText('Terrain 1');
    expect(screen.queryByRole('button', { name: /^Filtres/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Alertes/ })).toBeInTheDocument();
  });

  it('« Effacer » réinitialise les filtres et mémorise le reset', async () => {
    // Explicite : un test antérieur du fichier laisse getMyRating résolu sur un niveau non nul
    // (mockResolvedValue n'est pas réinitialisé par clearAllMocks) — sans ce repli, l'auto-
    // centrage niveau ajoute un 2e filtre actif.
    mocked.getMyRating.mockResolvedValue(null);
    mocked.getOpenMatches.mockResolvedValue([
      match({ id: 'm1', resourceName: 'Terrain 1', competitive: false }),
    ] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);
    await screen.findByText('Terrain 1');

    ouvrirFacette(/Type/);
    fireEvent.click(screen.getByRole('button', { name: 'Amicale' }));
    // La puce Type porte désormais la valeur (✕ à côté) — chip « Amicale » du panneau ouvert
    // à part, viser le ✕ lève l'ambiguïté entre les deux boutons « Amicale ».
    await waitFor(() => expect(screen.getByLabelText('Effacer Type')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Effacer' }));
    await waitFor(() => expect(mockedSavePref).toHaveBeenLastCalledWith(
      expect.objectContaining({ fMin: 1, fMax: 8, kindFilter: 'all', genderFilter: 'all', availability: 'all' }), 'club',
    ));
    expect(screen.getByText('Terrain 1')).toBeInTheDocument();
  });

  describe('club à niveau désactivé', () => {
    const noLevel = { ...(club as unknown as Record<string, unknown>), levelSystemEnabled: false } as never;

    it('la puce « Type » disparaît, la puce « Genre » reste', async () => {
      mocked.getOpenMatches.mockResolvedValue([match()] as never);
      render(<ThemeProvider><OpenMatches club={noLevel} /></ThemeProvider>);
      await screen.findByText('Terrain 1');
      expect(screen.queryByRole('button', { name: /^Type/ })).toBeNull();
      expect(screen.getByRole('button', { name: /^Genre/ })).toBeInTheDocument();
      ouvrirFacette(/Genre/);
      expect(screen.getByRole('button', { name: 'Féminine' })).toBeInTheDocument();
    });

    // Cas déterministe ET réaliste : le joueur a réglé sa fourchette AVANT que le club coupe
    // le niveau — la préférence survit dans localStorage. Sans gate, `byLevel` écarte la
    // partie et l'état vide accuse « vos filtres », pendant que le badge affiche 0 et
    // qu'aucun contrôle n'est offert pour le défaire.
    it('une fourchette mémorisée n’écarte plus aucune partie', async () => {
      mockedLoadPref.mockReturnValue({ fMin: 2, fMax: 4, kindFilter: 'all', genderFilter: 'all', availability: 'all' });
      mocked.getOpenMatches.mockResolvedValue([
        match({ id: 'm1', resourceName: 'Terrain 1', targetLevelMin: 7, targetLevelMax: 8 }),
      ] as never);
      render(<ThemeProvider><OpenMatches club={noLevel} /></ThemeProvider>);
      expect(await screen.findByText('Terrain 1')).toBeInTheDocument();
      expect(screen.getByText('1 partie')).toBeInTheDocument();
    });

    // « Effacer » doit compter EXACTEMENT ce que la barre offre. Avant, une préférence
    // mémorisée (fourchette + type) filtrait pour de vrai pendant que rien ne l'annonçait :
    // des parties disparaissaient sans cause visible ni moyen de défaire.
    it('une préférence mémorisée invisible (type, club sans classement) ne fait pas apparaître « Effacer »', async () => {
      // Objet COMPLET, comme le rend toujours la vraie `loadPartiesFilterPref()` (elle
      // applique `?? 'all'`/`?? null` — jamais `undefined`). Un `timeOfDay` manquant ferait
      // lire `hourFilterActive` comme actif (`undefined !== 'all'`), et « Effacer »
      // apparaîtrait à tort — piège de mock, pas un comportement réel.
      mockedLoadPref.mockReturnValue({
        fMin: 2, fMax: 4, kindFilter: 'friendly', genderFilter: 'all', availability: 'all', sport: 'all',
        timeOfDay: 'all', hourFrom: null, hourTo: null,
      });
      mocked.getOpenMatches.mockResolvedValue([match()] as never);
      render(<ThemeProvider><OpenMatches club={noLevel} /></ThemeProvider>);
      await screen.findByText('Terrain 1');
      expect(screen.queryByRole('button', { name: 'Effacer' })).toBeNull();
      expect(screen.getByText('1 partie')).toBeInTheDocument();
    });
  });
});

// Pendant club-page (page club, un seul club en scope) de « payer sa part depuis la
// confirmation (rails) » de OpenMatchRailCard.test.tsx — même règles (spec Décision 3),
// `club.onlinePaymentEnabled`/`stripeAccountStatus`/`requireOnlinePayment` au lieu du
// `RailJoinClub` par carte (un seul club ici, pas de rail cross-club).
describe('payer sa part depuis la confirmation (page club)', () => {
  const clubStripe = (over: Record<string, unknown> = {}) =>
    ({ id: 'c1', slug: 'demo', name: 'Club Démo', timezone: 'Europe/Paris', clubSports: PADEL_SPORTS, ...over } as never);

  beforeEach(() => {
    document.cookie = 'pv_auth=1; path=/';
    jest.clearAllMocks();
    mocked.getMyMemberships.mockResolvedValue([{ clubId: 'c1', slug: 'demo', isSubscriber: false, status: 'ACTIVE' }] as never);
    mockedLoadPref.mockReturnValue(null);
    mockedLoadOpenPref.mockReturnValue(true);
  });
  afterEach(() => { document.cookie = 'pv_auth=; max-age=0; path=/'; });

  it('propose les deux voies quand le club accepte la CB sans l’exiger', async () => {
    mocked.getOpenMatches.mockResolvedValue([match({ pricePerPlayer: '6.25' })] as never);
    render(<ThemeProvider><OpenMatches club={clubStripe({ onlinePaymentEnabled: true, requireOnlinePayment: false })} /></ThemeProvider>);
    fireEvent.click((await screen.findAllByRole('button', { name: /Rejoindre l'équipe/ }))[0]);

    // Deux cartes d'avenue à choisir (comme la modale de réservation), puis UN bouton d'action
    // dont le libellé suit le choix — le paiement en ligne est l'avenue par défaut.
    expect(await screen.findByRole('button', { name: /Payer en ligne/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Régler au club/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Payer ma part/ })).toBeInTheDocument();
  });

  it('n’offre que le paiement en ligne quand le club l’exige', async () => {
    mocked.getOpenMatches.mockResolvedValue([match({ pricePerPlayer: '6.25' })] as never);
    render(<ThemeProvider><OpenMatches club={clubStripe({ onlinePaymentEnabled: true, requireOnlinePayment: true })} /></ThemeProvider>);
    fireEvent.click((await screen.findAllByRole('button', { name: /Rejoindre l'équipe/ }))[0]);

    expect(await screen.findByRole('button', { name: /Payer ma part/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Régler au club/ })).not.toBeInTheDocument();
  });

  it('retombe sur le règlement au club quand la part est sous le minimum Stripe', async () => {
    mocked.getOpenMatches.mockResolvedValue([match({ pricePerPlayer: '0.40' })] as never);
    render(<ThemeProvider><OpenMatches club={clubStripe({ onlinePaymentEnabled: true, requireOnlinePayment: true })} /></ThemeProvider>);
    fireEvent.click((await screen.findAllByRole('button', { name: /Rejoindre l'équipe/ }))[0]);

    expect(await screen.findByRole('button', { name: 'Rejoindre la partie' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Payer ma part/ })).not.toBeInTheDocument();
  });

  it('sans Stripe actif : « Rejoindre » seul, réglé au club', async () => {
    mocked.getOpenMatches.mockResolvedValue([match({ pricePerPlayer: '6.25' })] as never);
    render(<ThemeProvider><OpenMatches club={clubStripe({ onlinePaymentEnabled: false })} /></ThemeProvider>);
    fireEvent.click((await screen.findAllByRole('button', { name: /Rejoindre l'équipe/ }))[0]);

    expect(await screen.findByRole('button', { name: 'Rejoindre la partie' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Payer ma part/ })).not.toBeInTheDocument();
  });

  it('« Régler au club » rejoint sans passer par Stripe', async () => {
    mocked.getOpenMatches.mockResolvedValue([match({ pricePerPlayer: '6.25' })] as never);
    render(<ThemeProvider><OpenMatches club={clubStripe({ onlinePaymentEnabled: true, requireOnlinePayment: false })} /></ThemeProvider>);
    fireEvent.click((await screen.findAllByRole('button', { name: /Rejoindre l'équipe/ }))[0]);
    fireEvent.click(await screen.findByRole('button', { name: /Régler au club/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Rejoindre la partie' }));

    await waitFor(() => expect(mocked.joinOpenMatch).toHaveBeenCalledWith(
      'demo', 'm1', 'session-cookie', { team: 1, slot: 1 }, { settle: 'CLUB' },
    ));
    expect(mocked.createStripeIntent).not.toHaveBeenCalled();
  });

  it('« Payer ma part » rejoint PUIS ouvre l’étape Stripe DANS la même feuille (place déjà tenue)', async () => {
    mocked.getOpenMatches.mockResolvedValue([match({ pricePerPlayer: '6.25' })] as never);
    render(<ThemeProvider><OpenMatches club={clubStripe({ onlinePaymentEnabled: true, requireOnlinePayment: false })} /></ThemeProvider>);
    fireEvent.click((await screen.findAllByRole('button', { name: /Rejoindre l'équipe/ }))[0]);
    const feuille = await screen.findByRole('dialog', { name: 'Rejoindre cette partie' });
    fireEvent.click(screen.getByRole('button', { name: /Payer ma part/ }));

    await waitFor(() => expect(mocked.joinOpenMatch).toHaveBeenCalledWith(
      'demo', 'm1', 'session-cookie', { team: 1, slot: 1 }, { settle: 'ONLINE' },
    ));
    const step = await screen.findByTestId('stripe-step');
    expect(step).toHaveAttribute('data-type', 'payment');
    // ⚠️ UNE SEULE PAGE : le formulaire de carte apparaît DANS la feuille déjà ouverte, pas
    // dans un second dialogue monté par-dessus.
    expect(feuille).toContainElement(step);
    // ⚠️ Un seul appel de join : l'étape Stripe ne rejoue jamais le join, elle règle seulement
    // la part d'une place déjà acquise (cf. CLAUDE.md — la tenue de place existe pour ça).
    expect(mocked.joinOpenMatch).toHaveBeenCalledTimes(1);
  });

  // ⚠️ Preuve COMPORTEMENTALE de l'invariant documenté (CLAUDE.md, OpenMatchModals) : annuler
  // l'étape Stripe ne « déjoint » jamais le joueur. `StripePaymentStep` est stubbé plus haut
  // dans ce fichier (il ne rend qu'un `<div data-testid="stripe-step">`), donc on ne peut pas
  // fermer via un bouton du formulaire — on passe par le VRAI mécanisme de fermeture de la
  // feuille (Échap, cf. components/match/JoinMatchSheet.tsx), non mocké ici.
  it('annuler l’étape Stripe par le vrai mécanisme de la feuille (Échap) ne rejoint pas deux fois ni ne quitte la partie', async () => {
    mocked.getOpenMatches.mockResolvedValue([match({ pricePerPlayer: '6.25' })] as never);
    render(<ThemeProvider><OpenMatches club={clubStripe({ onlinePaymentEnabled: true, requireOnlinePayment: false })} /></ThemeProvider>);
    fireEvent.click((await screen.findAllByRole('button', { name: /Rejoindre l'équipe/ }))[0]);
    fireEvent.click(await screen.findByRole('button', { name: /Payer ma part/ }));
    await screen.findByTestId('stripe-step');
    expect(mocked.joinOpenMatch).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByTestId('stripe-step')).not.toBeInTheDocument());
    expect(mocked.joinOpenMatch).toHaveBeenCalledTimes(1);
    expect(mocked.leaveOpenMatch).not.toHaveBeenCalled();
    expect(mocked.removeOpenMatchPlayer).not.toHaveBeenCalled();
  });
});

// Depuis le 2026-08-23 /parties est ouverte aux clubs sans padel (parties ouvertes au tennis).
// Le NIVEAU, lui, reste padel : la page ne doit y montrer aucune de ses trois notions.
describe('OpenMatches — un club sans padel n\'affiche aucune notion de niveau', () => {
  beforeEach(() => {
    document.cookie = 'pv_auth=1; path=/';
    jest.clearAllMocks();
    mocked.getMyMemberships.mockResolvedValue([{ clubId: 'c1', slug: 'demo', isSubscriber: false, status: 'ACTIVE' }] as never);
    mockedLoadPref.mockReturnValue(null);
    mockedLoadOpenPref.mockReturnValue(true);
  });
  afterEach(() => { document.cookie = 'pv_auth=; max-age=0; path=/'; });

  it('club de tennis seul : ni puce Niveau, ni puce Type, ni lien Classement', async () => {
    mocked.getOpenMatches.mockResolvedValue([match({ sport: { key: 'tennis', name: 'Tennis' } })] as never);
    render(<ThemeProvider><OpenMatches club={clubTennis} /></ThemeProvider>);
    await screen.findByText('Terrain 1');
    expect(screen.queryByRole('button', { name: /^Niveau/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Type/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Classement/i })).toBeNull();
  });

  // Garde non-vacante : sur un club padel, ces contrôles doivent toujours être là.
  it('club padel : la puce Type est bien rendue, et son panneau porte Classée', async () => {
    mocked.getOpenMatches.mockResolvedValue([match({ sport: { key: 'padel', name: 'Padel' } })] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);
    await screen.findByText('Terrain 1');
    expect(screen.getByRole('button', { name: /^Type/ })).toBeInTheDocument();
    ouvrirFacette(/Type/);
    expect(screen.getByRole('button', { name: 'Classée' })).toBeInTheDocument();
  });

  // ⚠️ Dans un club MIXTE, le garde de CLUB ne suffit pas : `clubHasPadel` y est vrai, donc
  // sans le gate par carte une partie de tennis offrirait « Saisir le résultat ».
  it('club mixte : une partie de tennis n\'offre pas la saisie de résultat', async () => {
    const past = new Date(Date.now() - 3 * 3600e3).toISOString();
    mocked.getOpenMatches.mockResolvedValue([
      match({ id: 'm-tennis', resourceName: 'Court 5', startTime: past, endTime: past, sport: { key: 'tennis', name: 'Tennis' }, viewerIsOrganizer: true }),
    ] as never);
    render(<ThemeProvider><OpenMatches club={clubMixte} /></ThemeProvider>);
    await screen.findByText('Court 5');
    expect(screen.queryByRole('button', { name: /résultat/i })).toBeNull();
  });
});

describe('OpenMatches — filtre par sport', () => {
  beforeEach(() => {
    document.cookie = 'pv_auth=1; path=/';
    jest.clearAllMocks();
    mocked.getMyMemberships.mockResolvedValue([{ clubId: 'c1', slug: 'demo', isSubscriber: false, status: 'ACTIVE' }] as never);
    mockedLoadPref.mockReturnValue(null);
    mockedLoadOpenPref.mockReturnValue(true);
  });
  afterEach(() => { document.cookie = 'pv_auth=; max-age=0; path=/'; });

  const deuxSports = () => mocked.getOpenMatches.mockResolvedValue([
    match({ id: 'm-padel', resourceName: 'Padel 1', sport: { key: 'padel', name: 'Padel' } }),
    match({ id: 'm-tennis', resourceName: 'Court 5', sport: { key: 'tennis', name: 'Tennis' } }),
  ] as never);

  it('filtrer sur Tennis n\'affiche que les parties de tennis', async () => {
    deuxSports();
    render(<ThemeProvider><OpenMatches club={clubMixte} /></ThemeProvider>);
    await screen.findByText('Padel 1');
    ouvrirFacette(/Sport/);
    fireEvent.click(screen.getByRole('button', { name: 'Tennis' }));
    await waitFor(() => expect(screen.queryByText('Padel 1')).toBeNull());
    expect(screen.getByText('Court 5')).toBeInTheDocument();
  });

  // ⚠️ L'immunité `mine` doit survivre à la facette de plus, comme aux quatre autres : une
  // partie que je joue ne disparaît JAMAIS derrière un filtre.
  it('une partie que je joue reste visible malgré le filtre sport', async () => {
    mocked.getOpenMatches.mockResolvedValue([
      match({ id: 'm-padel', resourceName: 'Padel 1', sport: { key: 'padel', name: 'Padel' }, viewerIsParticipant: true }),
      match({ id: 'm-tennis', resourceName: 'Court 5', sport: { key: 'tennis', name: 'Tennis' } }),
    ] as never);
    render(<ThemeProvider><OpenMatches club={clubMixte} /></ThemeProvider>);
    await screen.findByText('Padel 1');
    ouvrirFacette(/Sport/);
    fireEvent.click(screen.getByRole('button', { name: 'Tennis' }));
    await screen.findByText('Court 5');
    expect(screen.getByText('Padel 1')).toBeInTheDocument();
  });

  // ⚠️ Sans cette retombée, un sport mémorisé puis disparu de l'offre du club vide la liste
  // SANS facette pour le défaire (elle est masquée sous 2 options).
  it('un sport mémorisé absent de l\'offre du club n\'écarte rien', async () => {
    mockedLoadPref.mockReturnValue({ fMin: 1, fMax: 8, kindFilter: 'all', genderFilter: 'all', availability: 'all', sport: 'tennis' });
    mocked.getOpenMatches.mockResolvedValue([
      match({ resourceName: 'Padel 1', sport: { key: 'padel', name: 'Padel' } }),
    ] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);
    expect(await screen.findByText('Padel 1')).toBeInTheDocument();
  });

  it('club mono-sport : aucune puce Sport', async () => {
    mocked.getOpenMatches.mockResolvedValue([match({ sport: { key: 'padel', name: 'Padel' } })] as never);
    render(<ThemeProvider><OpenMatches club={club} /></ThemeProvider>);
    await screen.findByText('Terrain 1');
    expect(screen.queryByRole('button', { name: /^Sport/ })).toBeNull();
  });
});

describe('filtre « Quand » (jour + heure)', () => {
  beforeEach(() => {
    document.cookie = 'pv_auth=1; path=/';
    jest.clearAllMocks();
    mocked.getMyMemberships.mockResolvedValue([{ clubId: 'c1', slug: 'demo', isSubscriber: false, status: 'ACTIVE' }] as never);
    mockedLoadPref.mockReturnValue(null);
    mockedLoadOpenPref.mockReturnValue(true);
  });
  afterEach(() => { document.cookie = 'pv_auth=; max-age=0; path=/'; });

  // +2 jours : loin de « aujourd'hui »/« demain » (hors périmètre de ces tests, qui ne
  // portent que sur la tranche horaire), toujours dans le futur.
  const matchMorning = () => match({ id: 'm-morning', resourceName: 'Terrain 1', startTime: inDays(2, 9), endTime: inDays(2, 10) });
  const matchEvening = () => match({ id: 'm-evening', resourceName: 'Terrain 2', startTime: inDays(2, 19), endTime: inDays(2, 20) });

  it('« Soir » écarte la partie du matin', async () => {
    mocked.getOpenMatches.mockResolvedValue([matchMorning(), matchEvening()] as never);
    render(<ThemeProvider><OpenMatches club={clubUtc} /></ThemeProvider>);
    expect(await screen.findByText('Terrain 2')).toBeInTheDocument();
    expect(screen.getByText('Terrain 1')).toBeInTheDocument(); // les deux visibles avant filtrage

    ouvrirFacette(/Quand/);
    fireEvent.click(screen.getByRole('button', { name: 'Soir' }));
    await waitFor(() => expect(screen.queryByText('Terrain 1')).not.toBeInTheDocument());
    expect(screen.getByText('Terrain 2')).toBeInTheDocument();
  });

  it('une partie que je joue reste visible malgré le filtre « Quand »', async () => {
    mocked.getOpenMatches.mockResolvedValue([
      match({ id: 'm-morning', resourceName: 'Terrain 1', startTime: inDays(2, 9), endTime: inDays(2, 10), viewerIsParticipant: true }),
      matchEvening(),
    ] as never);
    render(<ThemeProvider><OpenMatches club={clubUtc} /></ThemeProvider>);
    await screen.findByText('Terrain 2');

    ouvrirFacette(/Quand/);
    fireEvent.click(screen.getByRole('button', { name: 'Soir' }));
    await waitFor(() => expect(screen.getByText('Terrain 1')).toBeInTheDocument()); // immunité `mine`
    expect(screen.getByText('Terrain 2')).toBeInTheDocument();
  });

  it('l’état vide parle de filtres quand « Quand » écarte tout', async () => {
    mocked.getOpenMatches.mockResolvedValue([matchMorning()] as never);
    render(<ThemeProvider><OpenMatches club={clubUtc} /></ThemeProvider>);
    await screen.findByText('Terrain 1');

    ouvrirFacette(/Quand/);
    fireEvent.click(screen.getByRole('button', { name: 'Soir' }));
    await waitFor(() => expect(screen.getByText('Aucune partie ne correspond à vos filtres.')).toBeInTheDocument());
  });

  it('les puces portent leur valeur une fois réglées', async () => {
    mocked.getOpenMatches.mockResolvedValue([matchMorning()] as never);
    render(<ThemeProvider><OpenMatches club={clubUtc} /></ThemeProvider>);
    await screen.findByText('Terrain 1');

    ouvrirFacette(/Quand/);
    fireEvent.click(screen.getByRole('button', { name: "Aujourd'hui" }));
    fireEvent.click(screen.getByRole('button', { name: 'Soir' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Aujourd'hui · Soir/ })).toBeInTheDocument());
  });

  it('mémorise l’heure au rechargement, jamais le jour', async () => {
    mocked.getOpenMatches.mockResolvedValue([matchMorning(), matchEvening()] as never);
    const { unmount } = render(<ThemeProvider><OpenMatches club={clubUtc} /></ThemeProvider>);
    await screen.findByText('Terrain 1');
    ouvrirFacette(/Quand/);
    fireEvent.click(screen.getByRole('button', { name: "Aujourd'hui" }));
    fireEvent.click(screen.getByRole('button', { name: 'Soir' }));
    await waitFor(() => expect(mockedSavePref).toHaveBeenCalledWith(expect.objectContaining({ timeOfDay: 'evening' }), 'club'));
    unmount();

    // Un 2e montage relit `loadPartiesFilterPref` — simuler ce que la mémorisation aurait
    // écrit (le mock ne persiste pas réellement entre les deux montages).
    mockedLoadPref.mockReturnValue({ fMin: 1, fMax: 8, kindFilter: 'all', genderFilter: 'all', availability: 'all', sport: 'all', timeOfDay: 'evening', hourFrom: null, hourTo: null });
    render(<ThemeProvider><OpenMatches club={clubUtc} /></ThemeProvider>);
    // Le jour, lui, n'a JAMAIS été relu depuis la préférence (elle ne le porte pas) : la puce
    // Quand n'affiche donc que l'heure, jamais un jour qu'on n'a pas redemandé.
    const puce = await screen.findByRole('button', { name: /^Soir$/ });
    fireEvent.click(puce); // ouvre son propre panneau
    const panel = screen.getByTestId('facet-panel-quand');
    expect(within(panel).getByRole('button', { name: 'Soir' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(panel).getByRole('button', { name: "Aujourd'hui" })).toHaveAttribute('aria-pressed', 'false');
  });

  // ⚠️ Le club a retiré ses heures creuses depuis que le joueur a mémorisé « Creuses » : les
  // options ne sont plus offertes, donc plus aucun contrôle pour défaire le filtre. Il ne doit
  // plus rien écarter — même garde que le sport orphelin.
  it('« Creuses » mémorisée mais club sans heures creuses : n’écarte rien', async () => {
    mockedLoadPref.mockReturnValue({
      fMin: 1, fMax: 8, kindFilter: 'all', genderFilter: 'all', availability: 'all', sport: 'all',
      timeOfDay: 'offPeak', hourFrom: null, hourTo: null,
    });
    mocked.getOpenMatches.mockResolvedValue([matchMorning(), matchEvening()] as never);
    render(<ThemeProvider><OpenMatches club={clubUtc} /></ThemeProvider>);
    expect(await screen.findByText('Terrain 1')).toBeInTheDocument();
    expect(screen.getByText('Terrain 2')).toBeInTheDocument();
  });
});
