import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { ClubNav } from '../../../components/layout/ClubNav';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

// EventSource n'existe pas en jsdom : stub minimal (requis par NotificationBell et ClubNav).
beforeAll(() => {
  (global as any).EventSource = class { onmessage: any = null; onerror: any = null; close() {} };
});

let pathname = '/tournois';
jest.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
}));
jest.mock('../../../lib/api', () => ({
  assetUrl: (p: string | null) => p,
  notificationsStreamUrl: () => 'http://x/stream',
  api: {
    getMyMemberships: jest.fn().mockResolvedValue([]),
    // consommés par ProfileMenu (rangée 1) à l'ouverture du menu
    getMyProfile: jest.fn().mockResolvedValue(null),
    getMyClubs: jest.fn().mockResolvedValue([]),
    getMyClubMembership: jest.fn().mockResolvedValue(null),
    getMyClubPackages: jest.fn().mockResolvedValue([]),
    // consommé par ProfileMenu (pastille de niveau sur l'avatar)
    getMyRating: jest.fn().mockResolvedValue(null),
    // consommés par NotificationBell
    getUnreadCount: jest.fn().mockResolvedValue({ count: 0 }),
    // consommé par ClubNav (badge 💬 Messages du header — les 3 familles de fils)
    getInboxUnread: jest.fn().mockResolvedValue({ count: 0 }),
    // consommé par ClubNav (pastille « parties ouvertes » de l'onglet Parties)
    getOpenMatches: jest.fn().mockResolvedValue([]),
    // consommés par ClubNav (badge « à venir » = réservations + tournois + events + cours)
    getMyReservations: jest.fn().mockResolvedValue([]),
    getMyTournaments: jest.fn().mockResolvedValue([]),
    getMyEvents: jest.fn().mockResolvedValue([]),
    getMyLessons: jest.fn().mockResolvedValue([]),
    getNotifications: jest.fn().mockResolvedValue({ items: [], nextCursor: null }),
    markNotificationRead: jest.fn().mockResolvedValue({ ok: true }),
    markAllNotificationsRead: jest.fn().mockResolvedValue({ ok: true }),
  },
}));

// ⚠️ Le club-cobaye ne doit PAS porter un slug de démonstration (`demo`, `demo-*`) : ces slugs
// retirent le raccourci back-office de l'en-tête (cf. `lib/access/demoClub.ts`), ce qui rendrait
// muettes des assertions ci-dessous sans que rien ne l'explique.
const club = { id: 'c1', slug: 'club-test', name: 'Club Démo', logoUrl: null } as never;
const clubWithLogo = { id: 'c1', slug: 'club-test', name: 'Club Démo', logoUrl: '/uploads/logos/demo.png' } as never;
const wrap = () => render(<ThemeProvider><ClubNav club={club} /></ThemeProvider>);

function clearCookies() {
  document.cookie = 'pv_auth=; max-age=0; path=/';
  document.cookie = 'clubId=; max-age=0; path=/';
}

describe('ClubNav', () => {
  beforeEach(() => { clearCookies(); pathname = '/tournois'; });
  afterEach(clearCookies);

  it('actualise le badge Agenda apres une mutation sans changer de page', async () => {
    const { api: mockApi } = require('../../../lib/api');
    document.cookie = 'pv_auth=1; path=/';
    wrap();
    await screen.findByText('Mon agenda');
    await waitFor(() => expect(mockApi.getMyReservations).toHaveBeenCalled());
    const before = mockApi.getMyReservations.mock.calls.length;
    mockApi.getMyReservations.mockResolvedValueOnce([]);
    mockApi.getMyEvents.mockResolvedValueOnce([]);
    mockApi.getMyTournaments.mockResolvedValueOnce([]);
    mockApi.getMyLessons.mockResolvedValueOnce([]);
    act(() => window.dispatchEvent(new Event('palova:agenda-updated')));
    await waitFor(() => expect(mockApi.getMyReservations.mock.calls.length).toBeGreaterThan(before));
    expect(pathname).toBe('/tournois');
    expect(screen.queryByLabelText(/\d+ à venir/)).not.toBeInTheDocument();
  });

  it('Club-house est le premier onglet, pointe sur la racine, et Réserver sur /reserver', () => {
    wrap();
    const labels = Array.from(document.querySelectorAll('.cn-tab .cn-tab-label')).map((el) => el.textContent);
    expect(labels[0]).toBe('Club-house');
    expect(screen.getByText('Club-house').closest('a')).toHaveAttribute('href', '/');
    expect(screen.getByText('Réserver').closest('a')).toHaveAttribute('href', '/reserver');
  });

  it("surligne Club-house (pas Réserver) sur la racine du club", () => {
    pathname = '/';
    wrap();
    expect(screen.getByText('Club-house').closest('a')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('Réserver').closest('a')).not.toHaveAttribute('aria-current');
  });

  // Righteous (`--font-brand`) n'existe qu'en graisse 400 : portée par ce seul onglet, elle le
  // faisait paraître plus fin que ses voisins en 600. Tous les libellés partagent désormais
  // l'écriture du Link (fontUI 14/600), donc AUCUN ne porte de police à lui.
  it('le libellé Club-house écrit comme les autres onglets (pas de police brand)', () => {
    wrap();
    const clubHouse = screen.getByText('Club-house') as HTMLElement;
    const reserver = screen.getByText('Réserver') as HTMLElement;
    expect(clubHouse.style.fontFamily).toBe('');
    expect(clubHouse.style.fontWeight).toBe('');
    expect(clubHouse.style.fontFamily).toBe(reserver.style.fontFamily);
  });

  it('affiche les onglets Réserver, Events et Club-house', () => {
    wrap();
    expect(screen.getByText('Réserver')).toBeInTheDocument();
    expect(screen.getByText('Activités')).toBeInTheDocument();
    expect(screen.getByText('Activités').closest('a')).toHaveAttribute('href', '/events');
    expect(screen.getByText('Club-house')).toBeInTheDocument();
    expect(screen.queryByText('Tournois')).not.toBeInTheDocument();
    expect(screen.queryByText('Infos')).not.toBeInTheDocument();
  });

  it('la marque Palova vise le domaine racine (pas le sous-domaine du club)', () => {
    wrap();
    const link = screen.getByLabelText('Accueil Palova');
    expect(link).toHaveAttribute('href');
    expect(link.getAttribute('href')).not.toContain('club-test.');
  });

  it('affiche le nom du club en titre non cliquable', () => {
    wrap();
    // Le nom est rendu en deux variantes (rangée 1 pour le desktop + pied de barre pour le
    // mobile), montrées selon le breakpoint via CSS ; aucune n'est un lien.
    expect(screen.getAllByText('Club Démo').length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: 'Club Démo' })).not.toBeInTheDocument();
  });

  it("surligne l'onglet actif selon le chemin courant (Events reste actif sur /tournois)", () => {
    wrap();
    expect(screen.getByText('Activités').closest('a')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('Réserver').closest('a')).not.toHaveAttribute('aria-current');
  });

  it('surligne Events sur /events', () => {
    pathname = '/events';
    wrap();
    expect(screen.getByText('Activités').closest('a')).toHaveAttribute('aria-current', 'page');
  });

  it("surligne Events sur la fiche d'un cours collectif (/cours/[id])", () => {
    pathname = '/cours/lesson-1';
    wrap();
    expect(screen.getByText('Activités').closest('a')).toHaveAttribute('aria-current', 'page');
  });

  it('expose les accroches CSS du mode mobile (libellé .cn-tab-label, onglet .cn-tab/.is-active)', () => {
    wrap();
    // chemin courant = /tournois → onglet Events actif
    const label = screen.getByText('Activités');
    expect(label).toHaveClass('cn-tab-label');
    const active = label.closest('a')!;
    expect(active).toHaveClass('cn-tab');
    expect(active).toHaveClass('is-active');

    const reserver = screen.getByText('Réserver').closest('a')!;
    expect(reserver).toHaveClass('cn-tab');
    expect(reserver).not.toHaveClass('is-active');
    // onglet nommé même quand l'icône est seule (mobile)
    expect(reserver).toHaveAttribute('aria-label', 'Réserver');
  });

  it("affiche le logo du club quand logoUrl est renseigné, lien vers l'accueil club, à la place de la marque Palova", () => {
    render(<ThemeProvider><ClubNav club={clubWithLogo} /></ThemeProvider>);
    const img = screen.getByRole('img', { name: 'Logo Club Démo' });
    expect(img).toHaveAttribute('src', '/uploads/logos/demo.png');
    expect(img.closest('a')).toHaveAttribute('href', '/');
    expect(screen.queryByLabelText('Accueil Palova')).not.toBeInTheDocument();
  });

  it('préfère le logotype horizontal (logoWideUrl) à l’icône dans le bandeau', () => {
    const clubWide = { id: 'c1', slug: 'club-test', name: 'Club Démo', logoUrl: '/uploads/logos/i.png', logoWideUrl: '/uploads/logos/w.png' } as never;
    render(<ThemeProvider><ClubNav club={clubWide} /></ThemeProvider>);
    const img = screen.getByRole('img', { name: 'Logo Club Démo' }) as HTMLImageElement;
    expect(img.src).toContain('/uploads/logos/w.png');
  });

  it("retombe sur la marque Palova quand le club n'a pas de logo", () => {
    wrap();
    expect(screen.getByLabelText('Accueil Palova')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /Logo/ })).not.toBeInTheDocument();
  });

  it("bascule sur la marque Palova si le logo du club échoue à charger (onError)", () => {
    render(<ThemeProvider><ClubNav club={clubWithLogo} /></ThemeProvider>);
    fireEvent.error(screen.getByRole('img', { name: 'Logo Club Démo' }));
    expect(screen.getByLabelText('Accueil Palova')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Logo Club Démo' })).not.toBeInTheDocument();
  });

  it('montre « Connexion » et masque « Mon agenda » sans session', () => {
    wrap();
    expect(screen.getByText('Connexion')).toBeInTheDocument();
    expect(screen.queryByText('Mon agenda')).not.toBeInTheDocument();
  });

  it('montre « Mon agenda » et masque « Connexion » avec une session', async () => {
    document.cookie = 'pv_auth=1; path=/';
    wrap();
    expect(await screen.findByText('Mon agenda')).toBeInTheDocument();
    expect(screen.queryByText('Connexion')).not.toBeInTheDocument();
  });

  it("affiche un badge du nombre d'éléments à venir (réservations + tournois) sur l'onglet Mon agenda", async () => {
    const { api: mockApi } = require('../../../lib/api');
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const past = new Date(Date.now() - 86_400_000).toISOString();
    mockApi.getMyReservations.mockResolvedValueOnce([
      { id: 'r1', status: 'CONFIRMED', startTime: future, endTime: future, resource: { club: { slug: 'club-test' } } },
      { id: 'r2', status: 'CONFIRMED', startTime: future, endTime: future, resource: { club: { slug: 'club-test' } } },
      { id: 'r3', status: 'CANCELLED', startTime: future, endTime: future, resource: { club: { slug: 'club-test' } } }, // annulée → exclue
      { id: 'r4', status: 'CONFIRMED', startTime: past, endTime: past, resource: { club: { slug: 'club-test' } } },     // passée → exclue
      { id: 'r5', status: 'CONFIRMED', startTime: future, endTime: future, resource: { club: { slug: 'autre' } } }, // autre club → exclue
    ]);
    mockApi.getMyTournaments.mockResolvedValueOnce([
      { id: 'tr1', status: 'CONFIRMED', tournament: { status: 'PUBLISHED', startTime: future, endTime: future, club: { slug: 'club-test' } } },  // à venir → compté
      { id: 'tr2', status: 'CONFIRMED', tournament: { status: 'PUBLISHED', startTime: past, endTime: past, club: { slug: 'club-test' } } },      // passé → exclu
      { id: 'tr3', status: 'CANCELLED', tournament: { status: 'PUBLISHED', startTime: future, endTime: future, club: { slug: 'club-test' } } },  // annulé → exclu
      { id: 'tr4', status: 'CONFIRMED', tournament: { status: 'PUBLISHED', startTime: future, endTime: future, club: { slug: 'autre' } } }, // autre club → exclu
    ]);
    document.cookie = 'pv_auth=1; path=/';
    // Le badge DOIT suivre la portée choisie par le joueur sur la page (sinon la pastille et
    // le compteur de l'onglet « À venir » divergent) : ici « Ce club ».
    window.localStorage.setItem('palova:agenda-scope:c1', 'club');
    wrap();
    // 2 réservations + 1 tournoi à venir sur le club courant
    expect(await screen.findByLabelText('3 à venir')).toBeInTheDocument();
    window.localStorage.clear();
  });

  it('portée « tous mes clubs » (défaut) : le badge compte aussi les autres clubs', async () => {
    const { api: mockApi } = require('../../../lib/api');
    const future = new Date(Date.now() + 86_400_000).toISOString();
    mockApi.getMyReservations.mockResolvedValueOnce([
      { id: 'r1', status: 'CONFIRMED', startTime: future, endTime: future, resource: { club: { slug: 'club-test' } } },
      { id: 'r2', status: 'CONFIRMED', startTime: future, endTime: future, resource: { club: { slug: 'autre' } } },
    ]);
    document.cookie = 'pv_auth=1; path=/';
    window.localStorage.clear(); // aucune préférence → défaut « tous mes clubs »
    wrap();
    expect(await screen.findByLabelText('2 à venir')).toBeInTheDocument();
  });

  it("la pastille « à venir » (Résas) est en accent — même style que l'onglet À venir, pas le rouge notification", async () => {
    const { api: mockApi } = require('../../../lib/api');
    const future = new Date(Date.now() + 86_400_000).toISOString();
    mockApi.getMyReservations.mockResolvedValueOnce([
      { id: 'r1', status: 'CONFIRMED', startTime: future, endTime: future, resource: { club: { slug: 'club-test' } } },
    ]);
    document.cookie = 'pv_auth=1; path=/';
    wrap();
    const badge = await screen.findByLabelText('1 à venir');
    // Accent du thème (bleu Palova par défaut), pas le rouge danger des non-lus.
    expect(badge.style.background).not.toBe('rgb(178, 60, 23)');
    expect(badge.style.background).toBeTruthy();
  });

  it("affiche l'icône Messages du header avec badge rouge de non-lus quand connecté", async () => {
    const { api: mockApi } = require('../../../lib/api');
    mockApi.getInboxUnread.mockResolvedValueOnce({ count: 4 });
    document.cookie = 'pv_auth=1; path=/';
    wrap();
    const link = await screen.findByLabelText('Messages');
    expect(link).toHaveAttribute('href', '/me/messages');
    const badge = await screen.findByLabelText('4 messages non lus');
    expect(badge.style.background).toBe('rgb(178, 60, 23)');
  });

  it("masque l'icône Messages sans session", () => {
    wrap();
    expect(screen.queryByLabelText('Messages')).not.toBeInTheDocument();
  });

  it("l'event window palova:dm-unread redéclenche le compteur de messages", async () => {
    const { api: mockApi } = require('../../../lib/api');
    document.cookie = 'pv_auth=1; path=/';
    wrap();
    await screen.findByLabelText('Messages');
    const callsBefore = mockApi.getInboxUnread.mock.calls.length;
    act(() => { window.dispatchEvent(new Event('palova:dm-unread')); });
    await waitFor(() => expect(mockApi.getInboxUnread.mock.calls.length).toBeGreaterThan(callsBefore));
  });

  // Un fil de partie lu (MatchChatThread.markRead) éteint aussi la pastille 💬 — même
  // rafraîchissement immédiat que la lecture d'un DM, sans attendre la prochaine navigation.
  it("l'event window palova:openmatch-unread redéclenche aussi le compteur de messages", async () => {
    const { api: mockApi } = require('../../../lib/api');
    document.cookie = 'pv_auth=1; path=/';
    wrap();
    await screen.findByLabelText('Messages');
    const callsBefore = mockApi.getInboxUnread.mock.calls.length;
    act(() => { window.dispatchEvent(new Event('palova:openmatch-unread')); });
    await waitFor(() => expect(mockApi.getInboxUnread.mock.calls.length).toBeGreaterThan(callsBefore));
  });

  it("affiche le nombre de parties à rejoindre sur l'onglet Parties (pastille accent)", async () => {
    const { api: mockApi } = require('../../../lib/api');
    mockApi.getOpenMatches.mockResolvedValueOnce([{ id: 'm1' }, { id: 'm2' }, { id: 'm3' }]);
    document.cookie = 'pv_auth=1; path=/';
    const clubPadel = { id: 'c1', slug: 'club-test', name: 'Club Démo', logoUrl: null, clubSports: [{ sport: { key: 'padel' } }] } as never;
    render(<ThemeProvider><ClubNav club={clubPadel} /></ThemeProvider>);
    const badge = await screen.findByLabelText('3 parties à rejoindre');
    expect(badge.textContent).toBe('3');
    // Pastille accent (bleu Palova par défaut), pas le rouge th.danger des non-lus.
    expect(badge.style.background).not.toBe('rgb(178, 60, 23)');
  });

  // Un non-lu s'allume à UN SEUL endroit (2026-09-06) : même avec des messages non lus, l'onglet
  // Parties n'affiche plus jamais de badge « non lus » — seulement « à rejoindre ».
  it("l'onglet Parties n'affiche plus de compteur de non-lus, même si 💬 en a", async () => {
    const { api: mockApi } = require('../../../lib/api');
    mockApi.getInboxUnread.mockResolvedValue({ count: 5 });
    mockApi.getOpenMatches.mockResolvedValueOnce([{ id: 'm1' }, { id: 'm2' }]);
    document.cookie = 'pv_auth=1; path=/';
    const clubPadel = { id: 'c1', slug: 'club-test', name: 'Club Démo', logoUrl: null, clubSports: [{ sport: { key: 'padel' } }] } as never;
    render(<ThemeProvider><ClubNav club={clubPadel} /></ThemeProvider>);
    expect(await screen.findByLabelText('5 messages non lus')).toBeInTheDocument();
    expect(await screen.findByLabelText('2 parties à rejoindre')).toBeInTheDocument();
    expect(screen.queryByLabelText('5 non lus')).not.toBeInTheDocument();
  });

  it('montre « Parties » sans session si le club a du padel (parties ouvertes publiques)', async () => {
    const padelClub = { id: 'c1', slug: 'club-test', name: 'Club Démo', logoUrl: null, clubSports: [{ sport: { key: 'padel' } }] } as never;
    render(<ThemeProvider><ClubNav club={padelClub} /></ThemeProvider>);
    expect(await screen.findByText('Parties')).toBeInTheDocument();
  });

  // Depuis le 2026-08-22 une partie ouverte peut naître au TENNIS : le garde de l'onglet ne
  // peut plus être `clubHasPadel`, sinon un club de tennis crée des parties que personne ne
  // peut voir (et l'affiche partagée renvoie à l'accueil).
  it('club de TENNIS seul : l\'onglet Parties est présent', async () => {
    const clubTennis = { id: 'c1', slug: 'club-test', name: 'Club Démo', logoUrl: null, clubSports: [{ sport: { key: 'tennis', name: 'Tennis' } }] } as never;
    render(<ThemeProvider><ClubNav club={clubTennis} /></ThemeProvider>);
    expect(await screen.findByText('Parties')).toBeInTheDocument();
  });

  // Garde non-vacante : un sport SANS parties ouvertes ne doit pas ouvrir l'onglet.
  it('club de SQUASH seul : pas d\'onglet Parties', async () => {
    const clubSquash = { id: 'c1', slug: 'club-test', name: 'Club Démo', logoUrl: null, clubSports: [{ sport: { key: 'squash', name: 'Squash' } }] } as never;
    render(<ThemeProvider><ClubNav club={clubSquash} /></ThemeProvider>);
    await screen.findByText('Réserver');
    expect(screen.queryByText('Parties')).toBeNull();
  });

  it("affiche l'icône « Espace club » (lien /admin, nouvel onglet) quand on gère ce club, quel que soit le rôle", async () => {
    const { api: mockApi } = require('../../../lib/api');
    mockApi.getMyClubs.mockResolvedValueOnce([{ clubId: 'c1', slug: 'club-test', name: 'Club Démo', role: 'STAFF' }]);
    document.cookie = 'pv_auth=1; path=/';
    wrap();
    const link = await screen.findByLabelText('Espace club');
    expect(link).toHaveAttribute('href', '/admin');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it("icône « Espace club » pointe vers l'AUTRE club géré (cross-sous-domaine, nouvel onglet) si on ne gère pas ce club-ci", async () => {
    const { api: mockApi } = require('../../../lib/api');
    mockApi.getMyClubs.mockResolvedValueOnce([{ clubId: 'autre-club', slug: 'x', name: 'X', role: 'OWNER' }]);
    document.cookie = 'pv_auth=1; path=/';
    wrap();
    const link = await screen.findByLabelText('Espace club');
    expect(link).toHaveAttribute('href', expect.stringContaining('x.'));
    // Cookie host-only (dev) → le lien passe par le pont de session (sans jeton), destination encodée
    // dans le fragment. Reste une vraie ancre : `target="_blank"` continue de fonctionner.
    expect(link).toHaveAttribute('href', expect.stringContaining('/session-bridge/depart#'));
    expect(link).toHaveAttribute('href', expect.stringContaining('to=%2Fadmin'));
    expect(link).toHaveAttribute('target', '_blank');
  });

  it("icône « Espace club » ouvre un popover listant chaque club quand on en gère plusieurs autres", async () => {
    const { api: mockApi } = require('../../../lib/api');
    mockApi.getMyClubs.mockResolvedValueOnce([
      { clubId: 'autre-1', slug: 'autre', name: 'Autre Club', role: 'ADMIN' },
      { clubId: 'autre-2', slug: 'troisieme', name: 'Troisième Club', role: 'STAFF' },
    ]);
    document.cookie = 'pv_auth=1; path=/';
    wrap();
    const btn = await screen.findByLabelText('Espace club');
    expect(btn.tagName).toBe('BUTTON');
    fireEvent.click(btn);
    const first = await screen.findByText('Espace club — Autre Club');
    expect(first.closest('a')).toHaveAttribute('target', '_blank');
    expect(screen.getByText('Espace club — Troisième Club')).toBeInTheDocument();
  });

  it("masque l'icône « Espace club » si on ne gère aucun club", async () => {
    const { api: mockApi } = require('../../../lib/api');
    mockApi.getMyClubs.mockResolvedValueOnce([]);
    document.cookie = 'pv_auth=1; path=/';
    wrap();
    await screen.findByText('Mon agenda'); // menu chargé
    expect(screen.queryByLabelText('Espace club')).not.toBeInTheDocument();
  });

  it("masque l'icône « Espace club » sans session", () => {
    wrap();
    expect(screen.queryByLabelText('Espace club')).not.toBeInTheDocument();
  });

  it("affiche l'icône Palova → accueil plateforme même sans session (visiteur anonyme), hors sous-domaine club", () => {
    wrap();
    const link = screen.getByLabelText('Palova — où jouer : clubs, parties et tournois');
    // L'ex-page /decouvrir a fusionné dans l'accueil : l'icône y mène directement.
    expect(link.getAttribute('href')).not.toContain('/decouvrir');
    // Hôte plateforme (pas le sous-domaine du club courant), racine.
    expect(link.getAttribute('href')).not.toContain('club-test.');
    expect(link.getAttribute('href')).toMatch(/\/$/);
  });

  it("affiche l'icône Palova → /decouvrir aussi connecté", () => {
    document.cookie = 'pv_auth=1; path=/';
    wrap();
    expect(screen.getByLabelText('Palova — où jouer : clubs, parties et tournois')).toBeInTheDocument();
  });

  // Une démonstration masque le raccourci BACK-OFFICE : il enverrait le prospect dans un espace
  // de gestion qu'il n'a pas demandé.
  // ⚠️ L'icône Palova, elle, a été retirée puis REMISE le 2026-08-12 (décision d'Emil). Le motif
  // du retrait — « elle dépose le prospect sur le mur d'invitation » — ne tenait pas : il arrive
  // par un lien `?c=<code>`, qui pose un cookie sur `.palova.fr` pour 90 jours.
  describe('club de démonstration', () => {
    const demoClub = { id: 'c1', slug: 'demo', name: 'Padel Club Démo', logoUrl: null } as never;
    const demoProspect = { id: 'c1', slug: 'demo-padel-du-lac', name: 'Padel du Lac', logoUrl: null } as never;

    it("garde l'icône Palova dans l'en-tête", () => {
      render(<ThemeProvider><ClubNav club={demoClub} /></ThemeProvider>);
      expect(screen.getByLabelText('Palova — où jouer : clubs, parties et tournois')).toBeInTheDocument();
    });

    it("retire le raccourci « Espace club » même pour un gérant du club", async () => {
      const { api: mockApi } = require('../../../lib/api');
      mockApi.getMyClubs.mockResolvedValueOnce([{ clubId: 'c1', slug: 'demo', name: 'Padel Club Démo', role: 'OWNER' }]);
      document.cookie = 'pv_auth=1; path=/';
      render(<ThemeProvider><ClubNav club={demoClub} /></ThemeProvider>);
      await screen.findByText('Mon agenda'); // la liste des clubs gérés est arrivée
      expect(screen.queryByLabelText('Espace club')).not.toBeInTheDocument();
    });

    it("retire aussi le raccourci vers un AUTRE club géré", async () => {
      const { api: mockApi } = require('../../../lib/api');
      mockApi.getMyClubs.mockResolvedValueOnce([{ clubId: 'autre-club', slug: 'x', name: 'X', role: 'OWNER' }]);
      document.cookie = 'pv_auth=1; path=/';
      render(<ThemeProvider><ClubNav club={demoClub} /></ThemeProvider>);
      await screen.findByText('Mon agenda');
      expect(screen.queryByLabelText('Espace club')).not.toBeInTheDocument();
    });

    it('vaut pour une démonstration préparée par prospect : icône gardée, back-office masqué', async () => {
      const { api: mockApi } = require('../../../lib/api');
      mockApi.getMyClubs.mockResolvedValueOnce([{ clubId: 'c1', slug: 'demo-padel-du-lac', name: 'Padel du Lac', role: 'OWNER' }]);
      document.cookie = 'pv_auth=1; path=/';
      render(<ThemeProvider><ClubNav club={demoProspect} /></ThemeProvider>);
      await screen.findByText('Mon agenda');
      expect(screen.getByLabelText('Palova — où jouer : clubs, parties et tournois')).toBeInTheDocument();
      expect(screen.queryByLabelText('Espace club')).not.toBeInTheDocument();
    });
  });

  it('expose un libellé court (.cn-lbl-short) pour les onglets longs — affiché à la place du long sur mobile actif', async () => {
    document.cookie = 'pv_auth=1; path=/';
    pathname = '/me/reservations';
    wrap();
    const full = await screen.findByText('Mon agenda');
    expect(full).toHaveClass('cn-tab-label', 'cn-lbl-full');
    const short = screen.getByText('Agenda');
    expect(short).toHaveClass('cn-tab-label', 'cn-lbl-short');
    // même onglet, actif, toujours nommé par son libellé complet
    const link = full.closest('a')!;
    expect(short.closest('a')).toBe(link);
    expect(link).toHaveClass('is-active');
    expect(link).toHaveAttribute('aria-label', 'Mon agenda');
    // le span court est le dernier enfant (cible CSS mobile .cn-tab-label:last-child)
    expect(link.lastElementChild).toBe(short);
    // les onglets sans version courte n'en rendent pas
    expect(screen.getByText('Réserver').closest('a')!.querySelector('.cn-lbl-short')).toBeNull();
  });

  it("la règle CSS mobile ≤400px qui rétrécit l'avatar exclut le badge de non-lus (position:absolute) pour ne pas l'écraser (régression collision de sélecteur)", () => {
    // jsdom n'applique pas les media queries au layout : ce test ne peut vérifier que la
    // PRÉSENCE littérale de l'exclusion dans le texte de la règle CSS, pas son effet visuel
    // réel (pastille 16x16 non écrasée à 34x34 sur un vrai navigateur ≤400px). Le badge de
    // NotificationBell a toujours position:absolute en première propriété de son style inline
    // (span overlay) ; l'avatar ProfileMenu (span d'initiales) ne l'a jamais — c'est la
    // distinction que le sélecteur `:not([style*="position: absolute"])` exploite.
    wrap();
    const style = document.querySelector('style');
    expect(style).not.toBeNull();
    expect(style!.textContent).toContain(
      '.cn-actions > div > button > span:not([style*="position: absolute"]), .cn-actions > div > button > img'
    );
  });
});

describe('mur « Palova sur votre site » ferme', () => {
  const walled = { id: 'c1', slug: 'club-test', name: 'Club Demo', logoUrl: null, showPlatformLinks: false } as never;

  it('retire le rond Palova de la barre', () => {
    render(<ThemeProvider><ClubNav club={walled} /></ThemeProvider>);
    expect(screen.queryByLabelText('Palova \u2014 o\u00f9 jouer : clubs, parties et tournois')).not.toBeInTheDocument();
  });

  // \u26a0\ufe0f En jsdom `platformUrl('/')` vaut `http://localhost/` (window.location sans port) : une
  // sonde qui chercherait \u00ab //localhost:3000 \u00bb ne matcherait JAMAIS rien et le test serait vide
  // de sens. Le cas \u00ab mur ouvert \u00bb ci-dessous prouve que cette sonde trouve bien des liens.
  const PLATFORM_HREF = 'http://localhost/';
  const platformLinks = (c: HTMLElement) => Array.from(c.querySelectorAll('a[href]'))
    .filter((a) => a.getAttribute('href') === PLATFORM_HREF);

  it('sans logo de club, la barre garde le nom du club et ne pose aucun lien vers la plateforme', () => {
    const { container } = render(<ThemeProvider><ClubNav club={walled} /></ThemeProvider>);
    // Le nom est rendu deux fois : `.cn-title` (rangee 1) et `.cn-title-bottom` (mobile).
    expect(screen.getAllByText('Club Demo').length).toBeGreaterThan(0);
    expect(platformLinks(container)).toHaveLength(0);
  });

  it('mur ouvert (defaut, champ absent) : le rond Palova ET le logotype de repli sont la', () => {
    const { container } = wrap();
    expect(screen.getByLabelText('Palova \u2014 o\u00f9 jouer : clubs, parties et tournois')).toBeInTheDocument();
    // Non-vacuite : sans mur, le club-cobaye (sans logo) porte le logotype de repli ET le rond,
    // donc la sonde doit trouver au moins deux liens vers l'hote plateforme.
    expect(platformLinks(container).length).toBeGreaterThanOrEqual(2);
  });
});
