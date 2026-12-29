import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ProfileMenu } from '../../../components/layout/ProfileMenu';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

const push = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: jest.fn(), back: jest.fn() }),
}));

const hardNavigate = jest.fn();
jest.mock('../../../lib/nav', () => ({
  hardNavigate: (...a: unknown[]) => hardNavigate(...a),
  currentHost: () => 'localhost',
}));

// Contexte club contrôlable : slug null = hôte plateforme, sinon hôte club.
let clubCtx: { slug: string | null; club: { id: string; slug: string; name: string; levelSystemEnabled?: boolean; clubSports?: { id: string; sport: { key: string; name: string } }[] } | null; loading: boolean } =
  { slug: null, club: null, loading: false };
jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => clubCtx }));

jest.mock('../../../lib/api', () => ({
  api: {
    getMyProfile: jest.fn(),
    getMyClubs: jest.fn(),
    getMyClubMembership: jest.fn(),
    getMyClubPackages: jest.fn(),
    getMyClubSubscriptions: jest.fn(),
    getMyFacets: jest.fn(),
    getMyMemberships: jest.fn(),
    getMyRating: jest.fn(),
    setClubFavorite: jest.fn(),
  },
  assetUrl: (p: string | null) => (p ? `http://localhost:3001${p}` : null),
}));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api } = require('../../../lib/api') as { api: Record<string, jest.Mock> };

// État d'installation PWA contrôlable par test (objet stable — cf. note mocks CLAUDE.md).
const installCtx: { state: 'hidden' | 'native' | 'ios-manual' | 'android-manual'; promptInstall: jest.Mock } =
  { state: 'hidden', promptInstall: jest.fn() };
jest.mock('../../../lib/hooks/useInstallPrompt', () => ({ useInstallPrompt: () => installCtx }));

const profile = {
  id: 'u1', email: 'marc@palova.fr', firstName: 'Marc', lastName: 'Bidaut', phone: '0601020304', sex: 'MALE',
  birthDate: null, avatarUrl: null, locale: 'fr', isSuperAdmin: false,
};

const wrap = (direction?: 'down' | 'up') =>
  render(<ThemeProvider><ProfileMenu direction={direction} /></ThemeProvider>);

function clearCookies() {
  document.cookie = 'pv_auth=; max-age=0; path=/';
  document.cookie = 'clubId=; max-age=0; path=/';
}

const openMenu = () => fireEvent.click(screen.getByLabelText('Mon profil'));

describe('ProfileMenu', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearCookies();
    clubCtx = { slug: null, club: null, loading: false };
    api.getMyProfile.mockResolvedValue(profile);
    api.getMyClubs.mockResolvedValue([]);
    api.getMyClubMembership.mockResolvedValue(null);
    api.getMyClubPackages.mockResolvedValue([]);
    api.getMyClubSubscriptions.mockResolvedValue([]);
    api.getMyFacets.mockResolvedValue({ isCoach: false, isReferee: false });
    api.getMyMemberships.mockResolvedValue([]);
    api.getMyRating.mockResolvedValue(null);
    installCtx.state = 'hidden';
    installCtx.promptInstall = jest.fn();
  });
  afterEach(clearCookies);

  // Pseudo retiré du site le 2026-07-29 : la colonne reste en base et le payload la porte
  // encore, mais l'identité affichée est TOUJOURS « Prénom Nom » (via playerLabel).
  it('affiche Prénom Nom même quand le payload porte un pseudo', async () => {
    api.getMyProfile.mockResolvedValue({ ...profile, pseudo: 'padlo' });
    document.cookie = 'pv_auth=1; path=/';
    wrap();
    await screen.findByLabelText('Mon profil');
    openMenu();
    expect(await screen.findByText('Marc Bidaut')).toBeInTheDocument();
    expect(screen.queryByText('padlo')).not.toBeInTheDocument();
  });

  it('ne rend rien sans session', () => {
    const { container } = wrap();
    expect(container.querySelector('button')).toBeNull();
  });

  it('affiche le bouton avec une session, le menu reste fermé', async () => {
    document.cookie = 'pv_auth=1; path=/';
    wrap();
    const btn = await screen.findByLabelText('Mon profil');
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Se déconnecter')).not.toBeInTheDocument();
    // L'identité est chargée dès le montage (pour l'info-bulle de survol), mais le menu reste fermé.
    expect(api.getMyProfile).toHaveBeenCalled();
    expect(api.getMyClubs).not.toHaveBeenCalled(); // données par club encore paresseuses
  });

  it("bouton fermé : avatar en initiales + info-bulle « Nom · e-mail », sans ouvrir le menu", async () => {
    document.cookie = 'pv_auth=1; path=/';
    wrap();
    const btn = await screen.findByLabelText('Mon profil');
    // Initiales visibles dans le bouton dès le montage : on sait qui est connecté sans cliquer.
    await waitFor(() => expect(screen.getByText('MB')).toBeInTheDocument());
    expect(btn).toHaveAttribute('title', 'Marc Bidaut · marc@palova.fr'); // survol → identité complète
    expect(screen.queryByText('Se déconnecter')).not.toBeInTheDocument();  // menu toujours fermé
  });

  it("bouton fermé : photo d'avatar si disponible (pas d'initiales)", async () => {
    document.cookie = 'pv_auth=1; path=/';
    api.getMyProfile.mockResolvedValue({ ...profile, avatarUrl: '/uploads/avatars/u1-1.png' });
    const { container } = wrap();
    await screen.findByLabelText('Mon profil');
    await waitFor(() => {
      const img = container.querySelector('img');
      expect(img).not.toBeNull();
      expect(img!.getAttribute('src')).toContain('/uploads/avatars/u1-1.png');
    });
    expect(screen.queryByText('MB')).not.toBeInTheDocument(); // photo → pas d'initiales
  });

  it("pastille de niveau sur l'avatar (visible sans ouvrir le menu) + ligne Progression une fois ouvert", async () => {
    document.cookie = 'pv_auth=1; path=/';
    api.getMyRating.mockResolvedValue({ calibrated: true, level: 5.8, tier: 'Avancé', isProvisional: false, reliability: 90, matchesPlayed: 31 });
    wrap();
    const btn = await screen.findByLabelText('Mon profil — niveau 5.8');
    await waitFor(() => expect(btn).toHaveAttribute('title', 'Marc Bidaut · marc@palova.fr · niveau 5.8'));
    expect(screen.getByText('5.8')).toBeInTheDocument(); // pastille, menu fermé
    fireEvent.click(btn);
    expect(await screen.findByText('Avancé')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ma progression — niveau 5.8, Avancé' })).toHaveAttribute('href', '/me/profile?tab=niveau');
  });

  it('sans niveau connu : aucune pastille, aria-label générique', async () => {
    document.cookie = 'pv_auth=1; path=/';
    api.getMyRating.mockResolvedValue({ calibrated: false, level: null, tier: '—', isProvisional: true, reliability: 0, matchesPlayed: 0 });
    wrap();
    await screen.findByLabelText('Mon profil');
    expect(screen.queryByText(/Progression/)).not.toBeInTheDocument();
  });

  // Le club a coupé le système de niveau : la pastille de l'avatar et la ligne « Progression »
  // sont les DEUX seuls endroits où le niveau survivait au réglage — le menu étant monté sur
  // toutes les pages du club, c'était la fuite la plus visible.
  it('club à niveau désactivé : ni pastille, ni ligne Progression, ni niveau dans l’info-bulle', async () => {
    document.cookie = 'pv_auth=1; path=/';
    clubCtx = { slug: 'demo', club: { id: 'c1', slug: 'demo', name: 'Club Démo', levelSystemEnabled: false }, loading: false };
    api.getMyRating.mockResolvedValue({ calibrated: true, level: 5.8, tier: 'Avancé', isProvisional: false, reliability: 90, matchesPlayed: 31 });
    wrap();
    // On OUVRE d'abord et on attend le contenu du menu : sans ça, les assertions négatives
    // ci-dessous s'exécuteraient avant que la promesse de getMyRating soit résolue et
    // passeraient même avec le bug (test vide de sens).
    openMenu();
    await screen.findByText('Marc Bidaut');
    expect(screen.queryByText('Avancé')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Ma progression/ })).not.toBeInTheDocument();
    // Par rôle : menu ouvert, « Mon profil » nomme AUSSI le panneau (role="menu").
    const btn = screen.getByRole('button', { name: 'Mon profil' }); // aria-label générique, sans niveau
    expect(btn).toHaveAttribute('title', 'Marc Bidaut · marc@palova.fr');
    expect(screen.queryByText('5.8')).not.toBeInTheDocument();
  });

  // Un club sans niveau ne doit pas non plus faire payer l'appel réseau à chaque page.
  it('club à niveau désactivé : la note n’est même pas demandée à l’API', async () => {
    document.cookie = 'pv_auth=1; path=/';
    clubCtx = { slug: 'demo', club: { id: 'c1', slug: 'demo', name: 'Club Démo', levelSystemEnabled: false }, loading: false };
    wrap();
    await screen.findByLabelText('Mon profil');
    await waitFor(() => expect(api.getMyProfile).toHaveBeenCalled()); // effets écoulés
    expect(api.getMyRating).not.toHaveBeenCalled();
  });

  // Garde-fou : sur l'hôte plateforme il n'y a PAS de club, donc pas de réglage — le niveau
  // du joueur doit rester visible (c'est son niveau global, pas celui d'un club).
  it('hôte plateforme (aucun club) : le niveau reste affiché', async () => {
    document.cookie = 'pv_auth=1; path=/';
    clubCtx = { slug: null, club: null, loading: false };
    api.getMyRating.mockResolvedValue({ calibrated: true, level: 5.8, tier: 'Avancé', isProvisional: false, reliability: 90, matchesPlayed: 31 });
    wrap();
    await screen.findByLabelText('Mon profil — niveau 5.8');
    expect(screen.getByText('5.8')).toBeInTheDocument();
  });

  it('sport favori sans niveau (tennis) : jamais de pastille, même avec une note padel en base', async () => {
    document.cookie = 'pv_auth=1; path=/';
    api.getMyProfile.mockResolvedValue({ ...profile, preferredSport: { id: 's1', key: 'tennis', name: 'Tennis' } });
    api.getMyRating.mockResolvedValue({ calibrated: true, level: 5.8, tier: 'Avancé', isProvisional: false, reliability: 90, matchesPlayed: 31 });
    wrap();
    await screen.findByLabelText('Mon profil');
    expect(api.getMyRating).not.toHaveBeenCalled(); // le tennis ne porte pas de niveau : inutile d'interroger l'API
    expect(screen.queryByText(/Progression/)).not.toBeInTheDocument();
  });

  it('sport favori explicitement padel : interroge la note de ce sport', async () => {
    document.cookie = 'pv_auth=1; path=/';
    api.getMyProfile.mockResolvedValue({ ...profile, preferredSport: { id: 's2', key: 'padel', name: 'Padel' } });
    api.getMyRating.mockResolvedValue({ calibrated: true, level: 4.2, tier: 'Confirmé', isProvisional: false, reliability: 80, matchesPlayed: 10 });
    wrap();
    await screen.findByLabelText('Mon profil — niveau 4.2');
    expect(api.getMyRating).toHaveBeenCalledWith('session-cookie', 'padel');
  });

  it("au clic : identité (nom, e-mail, initiales) + déconnexion + liens", async () => {
    document.cookie = 'pv_auth=1; path=/';
    wrap();
    openMenu();
    expect(await screen.findByText('Marc Bidaut')).toBeInTheDocument();
    expect(screen.getByText('marc@palova.fr')).toBeInTheDocument();
    // Initiales à deux endroits : l'avatar du bouton + l'identité du menu ouvert.
    expect(screen.getAllByText('MB')).toHaveLength(2);
    expect(screen.getByText('Se déconnecter')).toBeInTheDocument();
    expect(screen.queryByText('Mes réservations')).not.toBeInTheDocument();
    expect(screen.getByText('Palova')).toBeInTheDocument();
    expect(screen.queryByText('Mes clubs')).not.toBeInTheDocument();
  });

  it('liste « Mes clubs » : club courant en tête « ici » (non navigant), clic sur un autre navigue via hardNavigate', async () => {
    document.cookie = 'pv_auth=1; path=/';
    clubCtx = { slug: 'paris', club: { id: 'c1', slug: 'paris', name: 'Padel Paris' }, loading: false };
    api.getMyMemberships.mockResolvedValue([
      { clubId: 'c1', slug: 'paris', isSubscriber: false, status: 'ACTIVE', isFavorite: false, club: { id: 'c1', slug: 'paris', name: 'Padel Paris', accentColor: '#5e93da' } },
      { clubId: 'c2', slug: 'lyon', isSubscriber: false, status: 'ACTIVE', isFavorite: false, club: { id: 'c2', slug: 'lyon', name: 'Padel Lyon', accentColor: '#ff6b6b' } },
      { clubId: 'c3', slug: 'nice', isSubscriber: false, status: 'BLOCKED', isFavorite: false, club: { id: 'c3', slug: 'nice', name: 'Padel Nice', accentColor: '#29c7ac' } },
    ]);
    wrap();
    openMenu();
    expect(await screen.findByText('Padel Lyon')).toBeInTheDocument();
    expect(screen.getByText('Padel Paris')).toBeInTheDocument(); // club courant, désormais affiché en tête
    expect(screen.getByText('ici')).toBeInTheDocument();
    expect(screen.queryByText('Padel Nice')).not.toBeInTheDocument(); // adhésion BLOCKED
    fireEvent.click(screen.getByText('Padel Lyon'));
    expect(hardNavigate).toHaveBeenCalledWith(expect.stringContaining('lyon.'));
    hardNavigate.mockClear();
    openMenu(); // le clic précédent a fermé le menu (setOpen(false) sur la navigation)
    fireEvent.click(await screen.findByText('Padel Paris')); // club courant : non navigant
    expect(hardNavigate).not.toHaveBeenCalled();
  });

  // Le saut vers un club doit emprunter le pont de session (cookie host-only en dev),
  // sinon on débarque sur le sous-domaine avec le cookie du compte précédent : c'est le
  // bug « je me reconnecte en B et je me retrouve en A sur le club ».
  it('« Mes clubs » : le saut vers un club passe par le pont de session, sans jeton dans l’URL', async () => {
    document.cookie = 'pv_auth=1; path=/';
    clubCtx = { slug: null, club: null, loading: false };
    api.getMyMemberships.mockResolvedValue([
      { clubId: 'c2', slug: 'lyon', isSubscriber: false, status: 'ACTIVE', isFavorite: false, club: { id: 'c2', slug: 'lyon', name: 'Padel Lyon', accentColor: '#ff6b6b' } },
    ]);
    wrap();
    openMenu();
    fireEvent.click(await screen.findByText('Padel Lyon'));
    const url = hardNavigate.mock.calls[0][0] as string;
    expect(url).toContain('/session-bridge/depart#');
    expect(url).not.toContain('token=');
  });

  // Le titre « Mes clubs » reste une ancre (clic droit / nouvel onglet préservés) : c'est son
  // href qui porte le pont, pas une interception du clic.
  it('« Mes clubs » emprunte le pont via son href, sans intercepter le clic', async () => {
    document.cookie = 'pv_auth=1; path=/';
    clubCtx = { slug: null, club: null, loading: false };
    api.getMyMemberships.mockResolvedValue([
      { clubId: 'c2', slug: 'lyon', isSubscriber: false, status: 'ACTIVE', isFavorite: false, club: { id: 'c2', slug: 'lyon', name: 'Padel Lyon', accentColor: '#ff6b6b' } },
    ]);
    wrap();
    openMenu();
    const link = await screen.findByRole('link', { name: 'Gérer mes clubs' });
    expect(link).toHaveAttribute('href', expect.stringContaining('lyon.'));
    expect(link).toHaveAttribute('href', expect.stringContaining('/session-bridge/depart#'));
    expect(link).toHaveAttribute('href', expect.stringContaining('to=%2Fme%2Fprofile%3Ftab%3Dclubs'));
  });

  // Un seul club, sur son propre sous-domaine : la section était masquée en entier (« elle
  // redouble ce que le joueur voit déjà ici »), or son titre est le SEUL lien du produit vers
  // /me/profile?tab=clubs — donc vers les deux seuls gestes qui y vivent, quitter et épingler.
  // Le lien est LOCAL ici (même hôte) : pas de rechargement ni de détour par le pont.
  it('membre d’un seul club, sur son sous-domaine : la section reste là, lien local', async () => {
    document.cookie = 'pv_auth=1; path=/';
    clubCtx = { slug: 'paris', club: { id: 'c1', slug: 'paris', name: 'Padel Paris' }, loading: false };
    api.getMyMemberships.mockResolvedValue([
      { clubId: 'c1', slug: 'paris', isSubscriber: false, status: 'ACTIVE', isFavorite: false, club: { id: 'c1', slug: 'paris', name: 'Padel Paris', accentColor: '#5e93da' } },
    ]);
    wrap();
    openMenu();
    const link = await screen.findByRole('link', { name: 'Gérer mes clubs' });
    expect(link).toHaveAttribute('href', '/me/profile?tab=clubs');
    expect(screen.getByText('ici')).toBeInTheDocument();
    expect(screen.getByText('Padel Paris')).toBeInTheDocument();
    // La ligne du club courant n'est pas navigante : seule son étoile est actionnable.
    expect(screen.getByRole('button', { name: 'Ajouter Padel Paris à mes favoris' })).toBeInTheDocument();
    expect(hardNavigate).not.toHaveBeenCalled();
  });

  it('aucune adhésion : la section « Mes clubs » reste masquée (rien à gérer)', async () => {
    document.cookie = 'pv_auth=1; path=/';
    clubCtx = { slug: 'paris', club: { id: 'c1', slug: 'paris', name: 'Padel Paris' }, loading: false };
    api.getMyMemberships.mockResolvedValue([]);
    wrap();
    openMenu();
    await screen.findByText('Marc Bidaut');
    expect(screen.queryByRole('link', { name: 'Gérer mes clubs' })).not.toBeInTheDocument();
    expect(screen.queryByText('ici')).not.toBeInTheDocument();
  });

  it("étoile favori : bascule via l'API et ne déclenche jamais la navigation du club", async () => {
    document.cookie = 'pv_auth=1; path=/';
    clubCtx = { slug: 'paris', club: { id: 'c1', slug: 'paris', name: 'Padel Paris' }, loading: false };
    api.getMyMemberships.mockResolvedValue([
      { clubId: 'c1', slug: 'paris', isSubscriber: false, status: 'ACTIVE', isFavorite: false, club: { id: 'c1', slug: 'paris', name: 'Padel Paris', accentColor: '#5e93da' } },
      { clubId: 'c2', slug: 'lyon', isSubscriber: false, status: 'ACTIVE', isFavorite: false, club: { id: 'c2', slug: 'lyon', name: 'Padel Lyon', accentColor: '#ff6b6b' } },
    ]);
    api.setClubFavorite.mockResolvedValue({ clubId: 'c2', isFavorite: true });
    wrap();
    openMenu();
    await screen.findByText('Padel Lyon');
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter Padel Lyon à mes favoris' }));
    expect(api.setClubFavorite).toHaveBeenCalledWith('c2', true, 'session-cookie');
    expect(hardNavigate).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retirer Padel Lyon de mes favoris' })).toBeInTheDocument());
  });

  it('repli à 4 autres clubs, « Tous mes clubs » déplie le reste sans naviguer', async () => {
    document.cookie = 'pv_auth=1; path=/';
    clubCtx = { slug: 'paris', club: { id: 'c1', slug: 'paris', name: 'Padel Paris' }, loading: false };
    api.getMyMemberships.mockResolvedValue([
      { clubId: 'c1', slug: 'paris', isSubscriber: false, status: 'ACTIVE', isFavorite: false, club: { id: 'c1', slug: 'paris', name: 'Padel Paris', accentColor: '#111' } },
      { clubId: 'c2', slug: 'lyon', isSubscriber: false, status: 'ACTIVE', isFavorite: false, club: { id: 'c2', slug: 'lyon', name: 'Padel Lyon', accentColor: '#222' } },
      { clubId: 'c3', slug: 'nice', isSubscriber: false, status: 'ACTIVE', isFavorite: false, club: { id: 'c3', slug: 'nice', name: 'Padel Nice', accentColor: '#222' } },
      { clubId: 'c4', slug: 'lille', isSubscriber: false, status: 'ACTIVE', isFavorite: false, club: { id: 'c4', slug: 'lille', name: 'Padel Lille', accentColor: '#222' } },
      { clubId: 'c5', slug: 'metz', isSubscriber: false, status: 'ACTIVE', isFavorite: false, club: { id: 'c5', slug: 'metz', name: 'Padel Metz', accentColor: '#222' } },
      { clubId: 'c6', slug: 'caen', isSubscriber: false, status: 'ACTIVE', isFavorite: false, club: { id: 'c6', slug: 'caen', name: 'Padel Caen', accentColor: '#222' } },
    ]);
    wrap();
    openMenu();
    expect(await screen.findByText('Padel Lyon')).toBeInTheDocument();
    expect(screen.getByText('Padel Nice')).toBeInTheDocument();
    expect(screen.getByText('Padel Lille')).toBeInTheDocument();
    expect(screen.getByText('Padel Metz')).toBeInTheDocument();
    expect(screen.queryByText('Padel Caen')).not.toBeInTheDocument(); // au-delà du cap de 4
    fireEvent.click(screen.getByText('Tous mes clubs (5)'));
    expect(screen.getByText('Padel Caen')).toBeInTheDocument(); // déplié
    expect(hardNavigate).not.toHaveBeenCalled();
  });

  it('hôte plateforme (slug null) : « Mes clubs » liste le club sans l\'exclure (aucun club « courant »)', async () => {
    document.cookie = 'pv_auth=1; path=/';
    api.getMyMemberships.mockResolvedValue([
      { clubId: 'c1', slug: 'paris', isSubscriber: false, status: 'ACTIVE', club: { id: 'c1', slug: 'paris', name: 'Padel Paris', accentColor: '#5e93da' } },
    ]);
    wrap();
    openMenu();
    await screen.findByText('Marc Bidaut');
    expect(screen.getByText('Padel Paris')).toBeInTheDocument();
  });

  it('hôte club : chip Abonné et soldes utilisables', async () => {
    document.cookie = 'pv_auth=1; path=/';
    clubCtx = { slug: 'demo', club: { id: 'c1', slug: 'demo', name: 'Club Démo' }, loading: false };
    api.getMyClubMembership.mockResolvedValue({ membershipNo: 'LIC42', status: 'ACTIVE', isSubscriber: true });
    api.getMyClubPackages.mockResolvedValue([
      { id: 'p1', kind: 'ENTRIES', creditsTotal: 10, creditsRemaining: 7, amountTotal: null, amountRemaining: null, purchasedAt: '2026-01-01', expiresAt: null, template: { name: 'Carnet 10', sportKeys: [] } },
      { id: 'p2', kind: 'ENTRIES', creditsTotal: 10, creditsRemaining: 0, amountTotal: null, amountRemaining: null, purchasedAt: '2026-01-01', expiresAt: null, template: { name: 'Carnet épuisé', sportKeys: [] } },
    ]);
    wrap();
    openMenu();
    expect(await screen.findByText('Abonné')).toBeInTheDocument();
    expect(screen.getByText('Carnet — 7 entrées')).toBeInTheDocument();
    expect(screen.queryByText(/Carnet — 0 entrée/)).not.toBeInTheDocument(); // solde épuisé masqué
  });

  it('club multi-sport : le sport apparaît à côté des soldes et abonnements', async () => {
    document.cookie = 'pv_auth=1; path=/';
    clubCtx = {
      slug: 'demo', loading: false,
      club: { id: 'c1', slug: 'demo', name: 'Club Démo', clubSports: [
        { id: 'cs1', sport: { key: 'padel', name: 'Padel' } },
        { id: 'cs2', sport: { key: 'tennis', name: 'Tennis' } },
      ] },
    };
    api.getMyClubPackages.mockResolvedValue([
      { id: 'p1', kind: 'WALLET', creditsTotal: null, creditsRemaining: null, amountTotal: '100', amountRemaining: '90', purchasedAt: '2026-01-01', expiresAt: null, template: { name: 'Avoir', sportKeys: ['tennis'] } },
    ]);
    api.getMyClubSubscriptions.mockResolvedValue([
      { id: 's1', planId: 'pl1', status: 'ACTIVE', startedAt: '2026-01-01', expiresAt: '2027-01-01', periodPriceSnapshot: '30', sportKeys: ['padel'], offPeakOnly: true, benefit: 'INCLUDED', discountPercent: null, dailyCap: null, weeklyCap: null, plan: { name: 'Abonnement Padel' } },
    ]);
    wrap();
    openMenu();
    expect(await screen.findByText('Porte-monnaie — 90,00 € · Tennis')).toBeInTheDocument();
    expect(screen.getByText('Abonnement Padel · Padel')).toBeInTheDocument();
  });

  it('affiche « Mes cours » quand le viewer est coach', async () => {
    document.cookie = 'pv_auth=1; path=/';
    clubCtx = { slug: 'demo', club: { id: 'c1', slug: 'demo', name: 'Club Démo' }, loading: false };
    api.getMyFacets.mockResolvedValue({ isCoach: true, isReferee: false });
    wrap();
    openMenu();
    expect(await screen.findByText('Mes cours')).toBeInTheDocument();
  });

  it("masque « Mes cours » quand le viewer n'est pas coach", async () => {
    document.cookie = 'pv_auth=1; path=/';
    clubCtx = { slug: 'demo', club: { id: 'c1', slug: 'demo', name: 'Club Démo' }, loading: false };
    api.getMyFacets.mockResolvedValue({ isCoach: false, isReferee: false });
    wrap();
    openMenu();
    await screen.findByText('Marc Bidaut'); // menu chargé
    expect(screen.queryByText('Mes cours')).not.toBeInTheDocument();
  });

  it('affiche « Arbitrage » quand le viewer est juge-arbitre', async () => {
    document.cookie = 'pv_auth=1; path=/';
    clubCtx = { slug: 'demo', club: { id: 'c1', slug: 'demo', name: 'Club Démo' }, loading: false };
    api.getMyFacets.mockResolvedValue({ isCoach: false, isReferee: true });
    wrap();
    openMenu();
    expect(await screen.findByText('Arbitrage')).toBeInTheDocument();
  });

  it("masque « Arbitrage » quand le viewer n'est pas juge-arbitre", async () => {
    document.cookie = 'pv_auth=1; path=/';
    clubCtx = { slug: 'demo', club: { id: 'c1', slug: 'demo', name: 'Club Démo' }, loading: false };
    api.getMyFacets.mockResolvedValue({ isCoach: false, isReferee: false });
    wrap();
    openMenu();
    await screen.findByText('Marc Bidaut'); // menu chargé
    expect(screen.queryByText('Arbitrage')).not.toBeInTheDocument();
  });

  // Garde-fou des suites qui montent le VRAI ClubNav (ClubReserve.*, OpenMatches…) : celui-ci rend
  // ProfileMenu, donc un appel api.* au montage casserait leurs mocks lib/api. L'hôte club + la
  // session sont posés exprès : la seule raison de ne pas appeler, c'est que le menu est fermé
  // (sans slug, le test passerait même si l'appel migrait dans un useEffect — donc ne prouverait rien).
  it("n'appelle les facettes qu'à l'ouverture du menu (paresse)", async () => {
    document.cookie = 'pv_auth=1; path=/';
    clubCtx = { slug: 'demo', club: { id: 'c1', slug: 'demo', name: 'Club Démo' }, loading: false };
    wrap();
    await screen.findByLabelText('Mon profil'); // montage + effets écoulés
    expect(api.getMyFacets).not.toHaveBeenCalled();
    openMenu();
    await waitFor(() => expect(api.getMyFacets).toHaveBeenCalledTimes(1));
  });

  it("hôte plateforme : pas de section soldes ni d'appel membership", async () => {
    document.cookie = 'pv_auth=1; path=/';
    wrap();
    openMenu();
    await screen.findByText('Marc Bidaut');
    expect(screen.queryByText('Mes soldes')).not.toBeInTheDocument();
    expect(api.getMyClubMembership).not.toHaveBeenCalled();
  });

  // Raccourci super-admin des DEUX côtés (décision d'Emil) : icône de la barre du haut
  // (sibling du menu) + entrée du menu, même destination.
  it('Superadmin : icône de la barre ET entrée du menu, seulement si super-admin', async () => {
    document.cookie = 'pv_auth=1; path=/';
    api.getMyProfile.mockResolvedValue({ ...profile, isSuperAdmin: true });
    wrap();
    const link = await screen.findByRole('link', { name: 'Superadmin' });
    expect(link).toHaveAttribute('href', '/superadmin'); // hôte plateforme : chemin local
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Superadmin' }));
    expect(push).toHaveBeenCalledWith('/superadmin');
  });

  it('ni icône ni entrée Superadmin pour un compte ordinaire', async () => {
    document.cookie = 'pv_auth=1; path=/';
    wrap();
    openMenu();
    await screen.findByText('Marc Bidaut');
    expect(screen.queryByRole('link', { name: 'Superadmin' })).not.toBeInTheDocument();
    expect(screen.queryByText('Superadmin')).not.toBeInTheDocument();
  });

  // `/superadmin` n'existe que sur l'hôte plateforme (son layout renvoie à l'accueil dès qu'un
  // slug est présent) : depuis un club le lien doit TRAVERSER l'hôte, en empruntant le pont de
  // session comme les sauts vers un club — sinon on débarque déconnecté en dev.
  it('sur un hôte club, les deux accès Superadmin traversent vers la plateforme via /session-bridge', async () => {
    document.cookie = 'pv_auth=1; path=/';
    clubCtx = { slug: 'demo', club: { id: 'c1', slug: 'demo', name: 'Club Démo' }, loading: false };
    api.getMyProfile.mockResolvedValue({ ...profile, isSuperAdmin: true });
    wrap();
    const href = (await screen.findByRole('link', { name: 'Superadmin' })).getAttribute('href') ?? '';
    expect(href).toContain('/session-bridge/depart#');
    expect(href).not.toContain('token=');
    expect(decodeURIComponent(href)).toContain('to=/superadmin');
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Superadmin' }));
    expect(decodeURIComponent(hardNavigate.mock.calls[0][0] as string)).toContain('to=/superadmin');
    expect(push).not.toHaveBeenCalledWith('/superadmin'); // jamais une navigation locale depuis un club
  });

  // Même piège pour la sortie « Palova » : un location.assign nu perdait la session en dev.
  it('« Palova » depuis un club emprunte aussi le pont de session', async () => {
    document.cookie = 'pv_auth=1; path=/';
    clubCtx = { slug: 'demo', club: { id: 'c1', slug: 'demo', name: 'Club Démo' }, loading: false };
    wrap();
    openMenu();
    fireEvent.click(await screen.findByText('Palova'));
    const url = hardNavigate.mock.calls[0][0] as string;
    expect(url).toContain('/session-bridge/depart#');
    expect(url).not.toContain('token=');
  });

  it("jamais de lien « Espace club » dans le menu (raccourci vit uniquement dans ClubNav)", async () => {
    document.cookie = 'pv_auth=1; path=/';
    clubCtx = { slug: 'demo', club: { id: 'c1', slug: 'demo', name: 'Club Démo' }, loading: false };
    wrap();
    openMenu();
    await screen.findByText('Palova'); // menu chargé
    expect(screen.queryByText('Espace club')).not.toBeInTheDocument();
    expect(screen.queryByText(/Espace club — /)).not.toBeInTheDocument();
    expect(api.getMyClubs).not.toHaveBeenCalled();
  });

  it('Échap et clic extérieur ferment le menu', async () => {
    document.cookie = 'pv_auth=1; path=/';
    wrap();
    openMenu();
    await screen.findByText('Se déconnecter');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByText('Se déconnecter')).not.toBeInTheDocument();
    openMenu();
    await screen.findByText('Se déconnecter');
    fireEvent.mouseDown(document.body);
    expect(screen.queryByText('Se déconnecter')).not.toBeInTheDocument();
  });

  it('propose un lien Aide', async () => {
    document.cookie = 'pv_auth=1; path=/';
    wrap();
    openMenu();
    expect(await screen.findByText('Aide')).toBeInTheDocument();
  });

  it('le lien « Mon profil » navigue vers /me/profile', async () => {
    document.cookie = 'pv_auth=1; path=/';
    wrap();
    openMenu();
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Mon profil' }));
    expect(push).toHaveBeenCalledWith('/me/profile');
  });

  it('signale un profil incomplet sur le lien « Mon profil »', async () => {
    document.cookie = 'pv_auth=1; path=/';
    api.getMyProfile.mockResolvedValue({ ...profile, phone: null });
    wrap();
    openMenu();
    expect(await screen.findByRole('menuitem', { name: 'Mon profil · incomplet' })).toBeInTheDocument();
  });

  it("affiche la photo d'avatar quand avatarUrl est défini, les initiales sinon", async () => {
    document.cookie = 'pv_auth=1; path=/';
    api.getMyProfile.mockResolvedValue({ ...profile, avatarUrl: '/uploads/avatars/u1-1.png' });
    const { container } = wrap();
    openMenu();
    await screen.findByText('Marc Bidaut');
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img!.getAttribute('src')).toContain('/uploads/avatars/u1-1.png');
    expect(screen.queryByText('MB')).not.toBeInTheDocument();
  });

  it("pas d'entrée Installer quand l'installation est impossible", async () => {
    document.cookie = 'pv_auth=1; path=/';
    wrap();
    openMenu();
    await screen.findByText('Marc Bidaut');
    expect(screen.queryByText("Installer l'application")).not.toBeInTheDocument();
  });

  it('état native : le clic déclenche le prompt du navigateur', async () => {
    document.cookie = 'pv_auth=1; path=/';
    installCtx.state = 'native';
    wrap();
    openMenu();
    fireEvent.click(await screen.findByText("Installer l'application"));
    expect(installCtx.promptInstall).toHaveBeenCalledTimes(1);
  });

  it("état ios-manual : le clic ouvre le tutoriel « Sur l'écran d'accueil »", async () => {
    document.cookie = 'pv_auth=1; path=/';
    installCtx.state = 'ios-manual';
    wrap();
    openMenu();
    fireEvent.click(await screen.findByText("Installer l'application"));
    expect(installCtx.promptInstall).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: "Installer l'application" })).toBeInTheDocument();
    expect(screen.getByText(/Sur l'écran d'accueil/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('Compris'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('état android-manual : le clic ouvre le tutoriel « menu de Chrome »', async () => {
    document.cookie = 'pv_auth=1; path=/';
    installCtx.state = 'android-manual';
    wrap();
    openMenu();
    fireEvent.click(await screen.findByText("Installer l'application"));
    expect(installCtx.promptInstall).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: "Installer l'application" })).toBeInTheDocument();
    expect(screen.getByText(/menu de Chrome/)).toBeInTheDocument();
    expect(screen.queryByText(/Sur l'écran d'accueil/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Compris'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('mur « Palova sur votre site » ferme', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    document.cookie = 'pv_auth=1; path=/';
    clubCtx = {
      slug: 'paris',
      club: { id: 'c1', slug: 'paris', name: 'Padel Paris', showPlatformLinks: false } as never,
      loading: false,
    };
    api.getMyProfile.mockResolvedValue(profile);
    api.getMyClubs.mockResolvedValue([]);
    api.getMyClubMembership.mockResolvedValue(null);
    api.getMyClubPackages.mockResolvedValue([]);
    api.getMyClubSubscriptions.mockResolvedValue([]);
    api.getMyFacets.mockResolvedValue({});
    api.getMyRating.mockResolvedValue(null);
    api.getMyMemberships.mockResolvedValue([
      { clubId: 'c1', slug: 'paris', status: 'ACTIVE', isFavorite: false, club: { id: 'c1', slug: 'paris', name: 'Padel Paris', accentColor: '#5e93da' } },
      { clubId: 'c2', slug: 'lyon', status: 'ACTIVE', isFavorite: false, club: { id: 'c2', slug: 'lyon', name: 'Padel Lyon', accentColor: '#ff6b6b' } },
    ]);
  });

  it('retire l\u2019entree « Palova » et les AUTRES clubs', async () => {
    wrap();
    await waitFor(() => expect(api.getMyProfile).toHaveBeenCalled());
    openMenu();
    await waitFor(() => expect(screen.getByText('Padel Paris')).toBeInTheDocument());
    expect(screen.queryByText('Palova')).not.toBeInTheDocument();
    expect(screen.queryByText('Padel Lyon')).not.toBeInTheDocument();
  });

  // Non-vacuite du test ci-dessus : mur ouvert, les deux sont bien la.
  it('mur ouvert : l\u2019entree « Palova » et les autres clubs sont la', async () => {
    clubCtx = { ...clubCtx, club: { ...(clubCtx.club as object), showPlatformLinks: true } as never };
    wrap();
    await waitFor(() => expect(api.getMyProfile).toHaveBeenCalled());
    openMenu();
    await waitFor(() => expect(screen.getByText('Padel Paris')).toBeInTheDocument());
    expect(screen.getByText('Palova')).toBeInTheDocument();
    expect(screen.getByText('Padel Lyon')).toBeInTheDocument();
  });

  // LE test de garde du chantier. Le titre « Mes clubs » est le seul lien nomme du produit vers
  // /me/profile?tab=clubs, la seule surface qui porte « Quitter un club ». Le faire disparaitre
  // avec la liste rendrait « quitter » impossible a un joueur mono-club, qui se connecte
  // forcement depuis le site de son club.
  it('garde le titre « Mes clubs » et la ligne du club courant', async () => {
    wrap();
    await waitFor(() => expect(api.getMyProfile).toHaveBeenCalled());
    openMenu();
    await waitFor(() => expect(screen.getByText('Padel Paris')).toBeInTheDocument());
    expect(screen.getByLabelText('G\u00e9rer mes clubs')).toHaveAttribute('href', '/me/profile?tab=clubs');
    expect(screen.getByText('ici')).toBeInTheDocument();
  });
});
