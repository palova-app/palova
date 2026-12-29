import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import MyProfilePage from '../../../app/me/profile/page';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
}));

let clubCtx: {
  slug: string | null;
  club: { id: string; slug: string; name: string; levelSystemEnabled?: boolean; clubSports?: { sport: { id: string; key: string; name: string } }[] } | null;
  loading: boolean;
} = { slug: null, club: null, loading: false };
jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => clubCtx }));

jest.mock('../../../components/layout/ClubNav', () => ({ ClubNav: () => <nav /> }));

jest.mock('../../../lib/api', () => ({
  api: {
    getMyProfile: jest.fn(), getMyClubs: jest.fn(), getMyClubMembership: jest.fn(),
    getMyClubPackages: jest.fn(), getMyClubSubscriptions: jest.fn(), getMyPayments: jest.fn(),
    getMyPaymentMethod: jest.fn(), removeMyPaymentMethod: jest.fn(),
    getAccountDeletionSummary: jest.fn(), deleteMyAccount: jest.fn(),
    updateMyProfile: jest.fn(), updateMyClubMembership: jest.fn(), uploadMyAvatar: jest.fn(),
    getMyRating: jest.fn().mockResolvedValue(null), getRatingHistory: jest.fn().mockResolvedValue([]),
    getMyClubMatchStats: jest.fn(), calibrateRating: jest.fn(), changePassword: jest.fn(), exportMyData: jest.fn(),
    // Bilan + courbe de l'onglet Niveau : c'est l'endpoint de la FICHE JOUEUR, lu sur soi —
    // le même que celui servi à qui consulte mon profil, pour que les deux ne divergent plus.
    // Résolu par défaut ici (et pas seulement dans un beforeEach) : l'effet tourne dans TOUS
    // les describes du fichier, y compris ceux qui ne parlent pas du niveau.
    getPlayerProfile: jest.fn().mockResolvedValue({ stats: null, levelPoints: [] }),
    // Gardé mocké alors que la page ne l'appelle plus : c'est ce qui permet d'affirmer
    // qu'aucun agrégat n'est refait localement à partir de mes matchs.
    getMyMatches: jest.fn().mockResolvedValue([]),
    getSports: jest.fn().mockResolvedValue([]),
    // Ex-onglet « Classement » de /parties, désormais dans Niveau (hôte club seulement).
    getClubLeaderboard: jest.fn(),
    // Onglet « Mes clubs ».
    getMyMemberships: jest.fn(), leaveClub: jest.fn(), setClubFavorite: jest.fn(),
  },
  assetUrl: (p: string | null) => (p ? `http://localhost:3001${p}` : null),
}));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api } = require('../../../lib/api') as { api: Record<string, jest.Mock> };

const profile = {
  id: 'u1', email: 'emil@palova.fr', firstName: 'Emil', lastName: 'Norvilede', pseudo: null, phone: '0639980001', sex: 'MALE',
  birthDate: '1973-07-08T00:00:00.000Z', avatarUrl: null, locale: 'fr', isSuperAdmin: false, showInLeaderboard: false,
  autoMatchProposals: false, acceptsFriendRequests: false, acceptsDirectMessages: true, preferredSport: null,
};

const PADEL = { id: 'sport-padel', key: 'padel', name: 'Padel', icon: '🎾', published: true };

/** Bilan servi par le serveur — le MÊME objet que celui de la fiche joueur. */
const mkAggregate = (over: Record<string, unknown> = {}) => ({
  played: 2, wins: 2, losses: 0, winRate: 100,
  setsWon: 4, setsLost: 0, gamesWon: 24, gamesLost: 14,
  currentStreak: 2, bestWinStreak: 2, form: ['W', 'W'],
  partners: [], opponents: [], nemesis: null, favouriteOpponent: null, playPattern: null,
  ...over,
});

/** Réponse de `getPlayerProfile` sur SOI : seuls le bilan et la courbe sont lus ici. */
const mkMyProfileCard = (stats: unknown, levelPoints: { playedAt: string; level: number }[] = []) => ({
  header: {}, canViewStats: true, statsClosedReason: null, canRequestStats: false,
  matches: [], matchesTotal: 0, hasMoreMatches: false, together: null,
  levelPoints, stats,
});

const PEER = (userId: string, firstName: string, played: number, wins: number) =>
  ({ userId, firstName, lastName: 'Durand', pseudo: null, played, wins });

const wrap = () => render(<ThemeProvider><MyProfilePage /></ThemeProvider>);
const onClub = () => { clubCtx = { slug: 'demo', club: { id: 'c1', slug: 'demo', name: 'Club Démo' }, loading: false }; };
const goTab = (label: string) => fireEvent.click(screen.getByRole('button', { name: label }));

// jsdom n'implémente pas URL.createObjectURL (l'aperçu local de l'avatar s'en sert).
// Stub local plutôt que global : AnnouncementStudio.test.tsx teste au contraire le repli
// quand l'API est absente, un stub dans jest.setup.ts le casserait.
beforeAll(() => {
  Object.defineProperty(URL, 'createObjectURL', { value: jest.fn(() => 'blob:avatar'), configurable: true });
});

describe('Page Mon profil — onglets + SaveBar', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    window.history.replaceState(null, '', '/me/profile');
    document.cookie = 'pv_auth=1; path=/';
    clubCtx = { slug: null, club: null, loading: false };
    api.getMyProfile.mockResolvedValue(profile);
    api.getMyClubs.mockResolvedValue([]);
    api.getMyMemberships.mockResolvedValue([]);
    api.getMyClubMembership.mockResolvedValue(null);
    api.getMyClubPackages.mockResolvedValue([]);
    api.getMyClubSubscriptions.mockResolvedValue([]);
    api.getMyPayments.mockResolvedValue([]);
    api.getMyPaymentMethod.mockResolvedValue(null);
    api.getAccountDeletionSummary.mockResolvedValue({ blockingClubs: [], futureReservations: 0, activeSubscriptions: 0, balances: [] });
    api.updateMyProfile.mockResolvedValue(profile);
    api.uploadMyAvatar.mockResolvedValue({ ...profile, avatarUrl: '/uploads/avatars/u1-2.png' });
    api.changePassword.mockResolvedValue({ ok: true });
    api.getMyClubMatchStats.mockResolvedValue({ wins: 0, losses: 0, streak: 0 });
    api.getPlayerProfile.mockResolvedValue(mkMyProfileCard(null));
    api.getClubLeaderboard.mockResolvedValue({
      sport: 'padel', entries: [],
      me: { optedIn: true, ranked: false, rank: null, level: null, matchesPlayed: 0, matchesToGo: 0 },
    });
  });
  afterEach(() => { document.cookie = 'pv_auth=; max-age=0; path=/'; });

  // --- Onglets ---

  it('ouvre sur Identité, sans barre d’enregistrement au repos', async () => {
    wrap();
    expect(await screen.findByRole('region', { name: 'Informations' })).toBeInTheDocument();
    expect(screen.queryByText('Modifications non enregistrées')).not.toBeInTheDocument();
  });

  it('change d’onglet et reflète l’onglet actif dans l’URL', async () => {
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    goTab('Préférences');
    expect(await screen.findByRole('region', { name: 'Préférences' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Informations' })).not.toBeInTheDocument();
    expect(window.location.search).toContain('tab=preferences');
  });

  it('ouvre sur l’onglet nommé dans ?tab= au montage', async () => {
    window.history.replaceState(null, '', '/me/profile?tab=securite');
    wrap();
    expect(await screen.findByRole('region', { name: 'Mot de passe' })).toBeInTheDocument();
  });

  it('hôte plateforme : pas d’onglet Portefeuille', async () => {
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    expect(screen.queryByRole('button', { name: 'Portefeuille' })).not.toBeInTheDocument();
  });

  it('?tab=portefeuille sur un hôte sans portefeuille retombe sur Identité (pas d’onglet mort)', async () => {
    window.history.replaceState(null, '', '/me/profile?tab=portefeuille');
    wrap();
    expect(await screen.findByRole('region', { name: 'Informations' })).toBeInTheDocument();
  });

  it('club OFF : pas d’onglet Niveau', async () => {
    clubCtx = { slug: 'demo', club: { id: 'c1', slug: 'demo', name: 'Club Démo', levelSystemEnabled: false }, loading: false };
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    expect(screen.queryByRole('button', { name: 'Niveau' })).not.toBeInTheDocument();
  });

  it('onglet Mes clubs : affiche les adhésions, quitter retire la ligne', async () => {
    api.getMyMemberships.mockResolvedValue([
      { clubId: 'c9', slug: 'other', isSubscriber: false, status: 'ACTIVE', isFavorite: false,
        club: { id: 'c9', slug: 'other', name: 'Padel Autre', city: 'Lyon', accentColor: '#222' } },
    ]);
    api.leaveClub.mockResolvedValue({ ok: true });
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    goTab('Mes clubs');
    expect(await screen.findByText('Padel Autre')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Quitter Padel Autre' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Quitter le club' }));

    await waitFor(() => expect(api.leaveClub).toHaveBeenCalledWith('c9', 'session-cookie'));
    await waitFor(() => expect(screen.queryByText('Padel Autre')).not.toBeInTheDocument());
  });

  // --- Brouillon & SaveBar ---

  it('éditer un champ révèle la barre et Enregistrer envoie le PATCH complet', async () => {
    wrap();
    fireEvent.change(await screen.findByLabelText('Téléphone'), { target: { value: '0700000000' } });
    expect(screen.getByText('Modifications non enregistrées')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(api.updateMyProfile).toHaveBeenCalledWith(
      expect.objectContaining({ phone: '0700000000', sex: 'MALE', birthDate: '1973-07-08' }), 'session-cookie',
    ));
    expect(await screen.findByText('Enregistré ✓')).toBeInTheDocument();
  });

  // Pseudo retiré du site le 2026-07-29 : plus de champ, et le PATCH ne le porte plus.
  it('onglet Identité : plus aucun champ Pseudo, et le PATCH ne l’envoie pas', async () => {
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    expect(screen.queryByLabelText('Pseudo')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Téléphone'), { target: { value: '0700000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(api.updateMyProfile).toHaveBeenCalled());
    expect(api.updateMyProfile.mock.calls[0][0]).not.toHaveProperty('pseudo');
  });

  // Le payload de lecture porte encore la colonne : elle ne doit s'afficher NULLE PART.
  it('onglet Identité : un pseudo en base ne s’affiche pas, le hero garde Prénom Nom', async () => {
    api.getMyProfile.mockResolvedValue({ ...profile, pseudo: 'DejaLa' });
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    expect(screen.getByText('Emil Norvilede')).toBeInTheDocument();
    expect(screen.queryByText('DejaLa')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Pseudo')).not.toBeInTheDocument();
  });

  it('les préférences sont différées : aucun appel réseau avant Enregistrer', async () => {
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    goTab('Préférences');
    const sw = await screen.findByRole('switch', { name: /Propose-moi les parties à mon niveau/ });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(sw);
    expect(api.updateMyProfile).not.toHaveBeenCalled();
    expect(screen.getByText('Modifications non enregistrées')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(api.updateMyProfile).toHaveBeenCalledWith(
      expect.objectContaining({ autoMatchProposals: true }), 'session-cookie',
    ));
  });

  // 3 depuis le 2026-08-10 : « Apparaître dans les classements » a rejoint l'onglet
  // Confidentialité, où vit l'autre réglage de visibilité (cf. le test juste en dessous).
  it('les préférences sont des interrupteurs, pas des boutons Oui/Non', async () => {
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    goTab('Préférences');
    await screen.findByRole('region', { name: 'Préférences' });
    expect(screen.getAllByRole('switch')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: 'Oui' })).not.toBeInTheDocument();
  });

  /**
   * Le classement est le SEUL endroit où un joueur réglé sur « Personne » apparaît quand même.
   * Son interrupteur doit donc se trouver AVEC le réglage des statistiques, pas dans un autre
   * onglet où personne ne pensera à le chercher.
   */
  it('le réglage du classement vit dans Confidentialité, avec celui des statistiques', async () => {
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    goTab('Confidentialité');
    const zone = await screen.findByRole('region', { name: 'Confidentialité' });
    expect(within(zone).getByRole('switch', { name: /classements/i })).toBeInTheDocument();
  });

  it('la langue est un champ figé « Français », pas un sélecteur', async () => {
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    goTab('Préférences');
    const field = await screen.findByLabelText('Langue');
    expect(field.tagName).not.toBe('SELECT');
    expect(field).toHaveTextContent('Français');
    expect(screen.getByText(/Anglais et espagnol arriveront plus tard/)).toBeInTheDocument();
  });

  it('le sport préféré est différé et part en preferredSportId', async () => {
    api.getSports.mockResolvedValue([PADEL]);
    wrap();
    const group = await screen.findByRole('group', { name: 'Sport préféré' });
    fireEvent.click(within(group).getByRole('button', { name: 'Padel' }));
    expect(api.updateMyProfile).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(api.updateMyProfile).toHaveBeenCalledWith(
      expect.objectContaining({ preferredSportId: 'sport-padel' }), 'session-cookie',
    ));
  });

  it('hôte club : le sport préféré ne propose que les sports du club (pas tout le catalogue plateforme)', async () => {
    const TENNIS_DE_TABLE = { id: 'sport-tdt', key: 'tennis_de_table', name: 'Tennis de table', icon: '🏓', published: true };
    api.getSports.mockResolvedValue([PADEL, TENNIS_DE_TABLE]);
    clubCtx = { slug: 'demo', club: { id: 'c1', slug: 'demo', name: 'Club Démo', clubSports: [{ sport: PADEL }] }, loading: false };
    wrap();
    const group = await screen.findByRole('group', { name: 'Sport préféré' });
    expect(within(group).getByRole('button', { name: 'Padel' })).toBeInTheDocument();
    // Retiré de /admin/settings (onglet Sports) → absent du club, même s'il reste au catalogue plateforme.
    expect(within(group).queryByRole('button', { name: 'Tennis de table' })).not.toBeInTheDocument();
  });

  it('hôte plateforme : le sport préféré propose tout le catalogue (pas de club à filtrer sur)', async () => {
    const TENNIS_DE_TABLE = { id: 'sport-tdt', key: 'tennis_de_table', name: 'Tennis de table', icon: '🏓', published: true };
    api.getSports.mockResolvedValue([PADEL, TENNIS_DE_TABLE]);
    wrap();
    const group = await screen.findByRole('group', { name: 'Sport préféré' });
    expect(within(group).getByRole('button', { name: 'Padel' })).toBeInTheDocument();
    expect(within(group).getByRole('button', { name: 'Tennis de table' })).toBeInTheDocument();
  });

  // Les pastilles du profil posent une valeur, elles ne l'effacent pas (Sexe, Côté, Main
  // n'offrent aucun « Aucun ») : le sport préféré ne doit pas faire exception.
  it('le sport préféré n\'offre pas de pastille « Aucun »', async () => {
    api.getSports.mockResolvedValue([PADEL]);
    wrap();
    const group = await screen.findByRole('group', { name: 'Sport préféré' });
    expect(within(group).queryByRole('button', { name: /aucun/i })).not.toBeInTheDocument();
    expect(within(group).getAllByRole('button')).toHaveLength(1);
  });

  it('le sexe se choisit en pills et part dans le même PATCH', async () => {
    wrap();
    const group = await screen.findByRole('group', { name: 'Sexe' });
    fireEvent.click(within(group).getByRole('button', { name: 'Femme' }));
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(api.updateMyProfile).toHaveBeenCalledWith(
      expect.objectContaining({ sex: 'FEMALE' }), 'session-cookie',
    ));
  });

  it('Annuler restaure le brouillon et cache la barre, sans appel réseau', async () => {
    wrap();
    const phone = await screen.findByLabelText('Téléphone');
    fireEvent.change(phone, { target: { value: '0700000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(phone).toHaveValue('0639980001');
    expect(screen.queryByText('Modifications non enregistrées')).not.toBeInTheDocument();
    expect(api.updateMyProfile).not.toHaveBeenCalled();
  });

  it('un échec d’enregistrement s’affiche dans la barre, sans flash de succès', async () => {
    api.updateMyProfile.mockRejectedValue(new Error('Boom'));
    wrap();
    fireEvent.change(await screen.findByLabelText('Téléphone'), { target: { value: '0700000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Boom');
    expect(screen.queryByText('Enregistré ✓')).not.toBeInTheDocument();
  });

  it('une édition faite pendant un enregistrement en vol n’est pas écrasée (régression)', async () => {
    let resolve!: (v: unknown) => void;
    api.updateMyProfile.mockReturnValue(new Promise((r) => { resolve = r; }));
    wrap();
    const phone = await screen.findByLabelText('Téléphone');
    fireEvent.change(phone, { target: { value: '0700000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    // L'utilisateur continue d'éditer pendant que la requête est en vol.
    fireEvent.change(phone, { target: { value: '0788888888' } });
    resolve(profile);
    await waitFor(() => expect(phone).toHaveValue('0788888888'));
    // …et la page reste dirty : la seconde édition n'a pas été enregistrée.
    expect(screen.getByText('Modifications non enregistrées')).toBeInTheDocument();
  });

  // --- Hors brouillon ---

  it('l’onglet Préférences ne rend AUCUN sélecteur de thème (il vit dans l’en-tête)', async () => {
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    goTab('Préférences');
    await screen.findByRole('region', { name: 'Préférences' });
    expect(screen.queryByText('Thème')).not.toBeInTheDocument();
    expect(screen.queryByText('Sombre')).not.toBeInTheDocument();
    // Le ThemeToggle de l'en-tête plateforme, lui, est bien là.
    expect(screen.getByLabelText('Changer de thème')).toBeInTheDocument();
  });

  it('l’upload d’avatar ne rend jamais la page dirty', async () => {
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    const file = new File(['x'], 'a.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Choisir une photo de profil'), { target: { files: [file] } });
    await waitFor(() => expect(api.uploadMyAvatar).toHaveBeenCalled());
    expect(screen.queryByText('Modifications non enregistrées')).not.toBeInTheDocument();
  });

  it('l’upload d’avatar pendant une édition ne détruit pas le brouillon (régression)', async () => {
    wrap();
    const phone = await screen.findByLabelText('Téléphone');
    fireEvent.change(phone, { target: { value: '0700000000' } });
    const file = new File(['x'], 'a.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Choisir une photo de profil'), { target: { files: [file] } });
    await waitFor(() => expect(api.uploadMyAvatar).toHaveBeenCalled());
    expect(phone).toHaveValue('0700000000');
  });

  it('refuse un format de fichier non supporté sans appeler l’API', async () => {
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    const file = new File(['x'], 'a.gif', { type: 'image/gif' });
    fireEvent.change(screen.getByLabelText('Choisir une photo de profil'), { target: { files: [file] } });
    expect(api.uploadMyAvatar).not.toHaveBeenCalled();
    expect(await screen.findByText(/Format d’image non supporté/)).toBeInTheDocument();
  });

  it('le mot de passe garde son bouton propre, hors de la barre', async () => {
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    goTab('Sécurité');
    fireEvent.change(await screen.findByLabelText('Mot de passe actuel'), { target: { value: 'old' } });
    fireEvent.change(screen.getByLabelText('Nouveau mot de passe'), { target: { value: 'password123' } });
    fireEvent.change(screen.getByLabelText('Confirmer le nouveau mot de passe'), { target: { value: 'password123' } });
    // Éditer le formulaire de mot de passe ne rend PAS la page dirty.
    expect(screen.queryByText('Modifications non enregistrées')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Modifier le mot de passe' }));
    await waitFor(() => expect(api.changePassword).toHaveBeenCalledWith('old', 'password123', 'session-cookie'));
    expect(await screen.findByText('Modifié ✓')).toBeInTheDocument();
  });

  it('refuse une confirmation qui ne correspond pas, sans appeler l’API', async () => {
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    goTab('Sécurité');
    fireEvent.change(await screen.findByLabelText('Nouveau mot de passe'), { target: { value: 'password123' } });
    fireEvent.change(screen.getByLabelText('Confirmer le nouveau mot de passe'), { target: { value: 'autre1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'Modifier le mot de passe' }));
    expect(await screen.findByText('Les mots de passe ne correspondent pas.')).toBeInTheDocument();
    expect(api.changePassword).not.toHaveBeenCalled();
  });

  it('refuse un nouveau mot de passe trop court, sans appeler l’API', async () => {
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    goTab('Sécurité');
    fireEvent.change(await screen.findByLabelText('Nouveau mot de passe'), { target: { value: 'court' } });
    fireEvent.change(screen.getByLabelText('Confirmer le nouveau mot de passe'), { target: { value: 'court' } });
    fireEvent.click(screen.getByRole('button', { name: 'Modifier le mot de passe' }));
    expect(await screen.findByText('Le mot de passe doit faire au moins 8 caractères.')).toBeInTheDocument();
    expect(api.changePassword).not.toHaveBeenCalled();
  });

  it('Sécurité : télécharge l\'export JSON de mes données', async () => {
    api.exportMyData.mockResolvedValue({ generatedAt: '2026-07-18T10:00:00Z', profile: {} });
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    goTab('Sécurité');
    fireEvent.click(await screen.findByRole('button', { name: /Télécharger mes données/ }));
    await waitFor(() => expect(api.exportMyData).toHaveBeenCalledWith('session-cookie'));
  });

  // --- Identité / Niveau ---

  it('le hero affiche l’identité ; l’email n’est plus un champ', async () => {
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    expect(screen.getByText('Emil Norvilede')).toBeInTheDocument();
    expect(screen.getByText('emil@palova.fr')).toBeInTheDocument();
    // L'astuce « L'email ne peut pas être modifié » n'a plus lieu d'être : plus aucun champ email.
    expect(screen.queryByText('L’email ne peut pas être modifié.')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Téléphone')).toHaveValue('0639980001');
  });

  it("l'onglet Identité expose Adresse / Code postal / Ville et les enregistre", async () => {
    wrap();
    fireEvent.change(await screen.findByLabelText('Adresse'), { target: { value: '1 av. du Club' } });
    fireEvent.change(screen.getByLabelText('Code postal'), { target: { value: '31000' } });
    fireEvent.change(screen.getByLabelText('Ville'), { target: { value: 'Toulouse' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(api.updateMyProfile).toHaveBeenCalledWith(
      expect.objectContaining({ address: '1 av. du Club', postalCode: '31000', city: 'Toulouse' }), 'session-cookie',
    ));
  });

  // L'onglet Niveau porte le niveau ET ce qui le produit : c'est le foyer unique des stats du
  // joueur (elles ont quitté l'onglet « Stats » de /parties, où elles surmontaient un classement
  // de club en mélangeant les portées).
  //
  // ⚠️ **Le bilan et la courbe viennent de l'endpoint de la FICHE JOUEUR, lu sur soi** — c'est
  // l'invariant que ce test garde : tant que la page interroge cette route avec MON id, ce que
  // je lis sur ma page est, par construction, ce que mon partenaire lit sur ma fiche. Le jour
  // où quelqu'un réintroduit un agrégat local, cette assertion tombe.
  it('l’onglet Niveau lit la fiche joueur sur soi : bilan + progression, sans répéter le niveau', async () => {
    api.getMyRating.mockResolvedValue({ calibrated: true, level: 5.2, tier: 'Intermédiaire', isProvisional: false, reliability: 80 });
    api.getSports.mockResolvedValue([PADEL]);
    api.getPlayerProfile.mockResolvedValue(mkMyProfileCard(mkAggregate(), [
      { playedAt: '2026-06-01T10:00:00.000Z', level: 4.4 },
      { playedAt: '2026-07-01T10:00:00.000Z', level: 5.2 },
    ]));
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    goTab('Niveau');
    expect(await screen.findByRole('region', { name: 'Bilan' })).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Progression' })).toBeInTheDocument();
    // Les blocs de la fiche, pas un panneau maison : anneau (« 2 matchs joués ») et pastilles V/D.
    expect(screen.getByText('2 V')).toBeInTheDocument();
    expect(screen.getByText('0 D')).toBeInTheDocument();
    expect(api.getPlayerProfile).toHaveBeenCalledWith('u1', 'session-cookie', 10, '');
    // Le hero du panneau supprimé ne doit pas revenir : `LevelBadge` porte déjà le niveau.
    expect(screen.queryByText(/Votre niveau/)).toBeNull();
    // Les deux sources qui faisaient diverger les deux écrans ne sont plus lues du tout.
    expect(api.getMyClubMatchStats).not.toHaveBeenCalled();
    expect(api.getMyMatches).not.toHaveBeenCalled();
  });

  // Le lien manquait : la fiche existait pour tout le monde sauf pour son propriétaire. Il est
  // posé au pied du bilan, avec la phrase qui dit qui le voit — « qui voit ça ? » et « qu'est-ce
  // qu'ils voient ? » sont la même question.
  it('l’onglet Niveau mène à ma propre fiche, sous les chiffres qu’elle expose', async () => {
    api.getMyRating.mockResolvedValue({ calibrated: true, level: 5.2, tier: 'Intermédiaire', isProvisional: false, reliability: 80 });
    api.getPlayerProfile.mockResolvedValue(mkMyProfileCard(mkAggregate()));
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    goTab('Niveau');
    const bilan = await screen.findByRole('region', { name: 'Bilan' });
    expect(within(bilan).getByRole('link', { name: /Voir ma fiche/ })).toHaveAttribute('href', '/joueurs/u1');
  });

  // Les partenaires et adversaires n'existaient QUE sur la fiche d'un autre : sur ma page, la
  // moitié la plus utile du bilan était invisible.
  it('l’onglet Niveau porte mes partenaires et adversaires, à la première personne', async () => {
    api.getMyRating.mockResolvedValue({ calibrated: true, level: 5.2, tier: 'Intermédiaire', isProvisional: false, reliability: 80 });
    api.getPlayerProfile.mockResolvedValue(mkMyProfileCard(mkAggregate({
      partners: [PEER('p1', 'Ines', 4, 3)],
      opponents: [PEER('o1', 'Karim', 3, 1)],
    })));
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    goTab('Niveau');
    expect(await screen.findByRole('region', { name: 'Avec qui je joue' })).toBeInTheDocument();
    expect(screen.getByText('Mes partenaires')).toBeInTheDocument();
    expect(screen.getByText('Mes adversaires')).toBeInTheDocument();
    expect(screen.queryByText('Ses partenaires')).toBeNull();
  });

  // Le trou le plus visible de l'ancien onglet : un bilan de N matchs sans qu'aucun de ces
  // matchs ne soit affiché — alors que n'importe qui les lisait sur ma fiche.
  it('l’onglet Niveau porte mes derniers matchs, cherchables', async () => {
    api.getMyRating.mockResolvedValue({ calibrated: true, level: 5.2, tier: 'Intermédiaire', isProvisional: false, reliability: 80 });
    api.getPlayerProfile.mockResolvedValue({
      ...mkMyProfileCard(mkAggregate()),
      matches: [{
        matchId: 'm1', status: 'CONFIRMED', sets: [[6, 3], [6, 4]], playedAt: '2026-07-12T18:00:00.000Z',
        winningTeam: 1, myTeam: 1, levelDelta: 0.06,
        players: [
          { userId: 'u1', team: 1, firstName: 'Emil', lastName: 'Norvilede', pseudo: null, isMe: true, level: 5.2 },
          { userId: 'u9', team: 2, firstName: 'Léa', lastName: 'Girard', pseudo: null, isMe: false, level: 5.1 },
        ],
      }],
      matchesTotal: 1,
    });
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    goTab('Niveau');
    expect(await screen.findByRole('region', { name: 'Mes derniers matchs' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Chercher un joueur/)).toBeInTheDocument();
    expect(screen.getAllByText('Léa Girard').length).toBeGreaterThan(0);
  });

  it('sur l’app d’un club, l’agrégat annonce qu’il dépasse ce club', async () => {
    onClub();
    api.getMyRating.mockResolvedValue({ calibrated: true, level: 5.2, tier: 'Intermédiaire', isProvisional: false, reliability: 80 });
    api.getPlayerProfile.mockResolvedValue(mkMyProfileCard(mkAggregate()));
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    goTab('Niveau');
    expect(await screen.findByText('tous vos clubs')).toBeInTheDocument();
  });

  // ⚠️ La LADDER a quitté cet onglet le 2026-08-11 pour /parties (contenu de club) ; il n'en
  // garde que MA place. Un test qui reverrait la liste ici signalerait que le classement a
  // repris sa place dans un écran de réglages de compte.
  it('hôte club : l’onglet Niveau porte ma place, pas la liste des joueurs', async () => {
    onClub();
    api.getClubLeaderboard.mockResolvedValue({
      sport: 'padel',
      entries: [
        { rank: 1, userId: 'u1', firstName: 'Emil', lastName: 'Norvilede', avatarUrl: null, level: 5.2, tier: 'Intermédiaire', matchesPlayed: 10 },
        { rank: 2, userId: 'u2', firstName: 'Ines', lastName: 'Andre', avatarUrl: null, level: 4.8, tier: 'Intermédiaire', matchesPlayed: 8 },
      ],
      me: { optedIn: true, ranked: true, rank: 1, level: 5.2, matchesPlayed: 10, matchesToGo: 0 },
    });
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    goTab('Niveau');
    expect(await screen.findByRole('region', { name: 'Ma place au classement' })).toBeInTheDocument();
    expect(screen.getByText('Ma place · Club Démo')).toBeInTheDocument();
    expect(await screen.findByText(/sur 2 au classement/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Voir le classement/i })).toHaveAttribute('href', '/classement');
    expect(screen.queryByTestId('lb-name')).toBeNull();
    expect(api.getClubLeaderboard).toHaveBeenCalledWith('demo', 'session-cookie', 'padel');
  });

  it('hôte plateforme : l’onglet Niveau ne parle pas de classement (pas de club)', async () => {
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    goTab('Niveau');
    await screen.findByRole('region', { name: 'Mon niveau' });
    expect(screen.queryByRole('region', { name: 'Ma place au classement' })).not.toBeInTheDocument();
    expect(api.getClubLeaderboard).not.toHaveBeenCalled();
  });

  it('niveau non calibré : état neutre, « Affiner » révèle le calibrage', async () => {
    api.getMyRating.mockResolvedValue({ calibrated: false, level: null, tier: '—', isProvisional: true, reliability: 10 });
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    goTab('Niveau');
    expect(await screen.findByText(/Niveau en cours de calibrage/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Affiner mon niveau/ }));
    expect(await screen.findByText(/Place le curseur sur le niveau/)).toBeInTheDocument();
  });

  it('calibrer envoie le niveau choisi', async () => {
    api.getMyRating.mockResolvedValue({ calibrated: false, level: null, tier: '—', isProvisional: true, reliability: 10 });
    api.calibrateRating.mockResolvedValue({ calibrated: true, level: 4, tier: 'Intermédiaire', isProvisional: true, reliability: 40 });
    wrap();
    await screen.findByRole('region', { name: 'Informations' });
    goTab('Niveau');
    fireEvent.click(await screen.findByRole('button', { name: /Affiner mon niveau/ }));
    // Le curseur vaut 4 par défaut (DEFAULT dans LevelCalibration).
    fireEvent.click(await screen.findByRole('button', { name: 'Valider mon niveau' }));
    await waitFor(() => expect(api.calibrateRating).toHaveBeenCalledWith(4, 'session-cookie', 'padel'));
  });
});

describe('Page Mon profil — licence (seconde ressource)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.history.replaceState(null, '', '/me/profile');
    document.cookie = 'pv_auth=1; path=/';
    onClub();
    api.getMyProfile.mockResolvedValue(profile);
    api.getMyClubs.mockResolvedValue([]);
    api.getMyMemberships.mockResolvedValue([]);
    api.getMyClubMembership.mockResolvedValue({ membershipNo: 'LIC42', status: 'ACTIVE', isSubscriber: true, since: '2024-03-01T00:00:00.000Z' });
    api.getMyClubPackages.mockResolvedValue([]);
    api.getMyClubSubscriptions.mockResolvedValue([]);
    api.getMyPayments.mockResolvedValue([]);
    api.getMyPaymentMethod.mockResolvedValue(null);
    api.getMyClubMatchStats.mockResolvedValue({ wins: 0, losses: 0, streak: 0 });
    api.getSports.mockResolvedValue([]);
    api.updateMyProfile.mockResolvedValue(profile);
    api.updateMyClubMembership.mockResolvedValue({ membershipNo: 'LIC99', status: 'ACTIVE', isSubscriber: true });
  });
  afterEach(() => { document.cookie = 'pv_auth=; max-age=0; path=/'; });

  it('la licence passe par la barre, pas par un bouton propre', async () => {
    wrap();
    const input = await screen.findByLabelText('N° de licence / adhérent');
    expect(input).toHaveValue('LIC42');
    fireEvent.change(input, { target: { value: 'LIC99' } });
    expect(screen.getByText('Modifications non enregistrées')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(api.updateMyClubMembership).toHaveBeenCalledWith('demo', 'LIC99', 'session-cookie'));
    // Profil non touché → pas de PATCH profil inutile.
    expect(api.updateMyProfile).not.toHaveBeenCalled();
  });

  it('profil ET licence dirty : les deux ressources partent sur un seul Enregistrer', async () => {
    wrap();
    fireEvent.change(await screen.findByLabelText('Téléphone'), { target: { value: '0700000000' } });
    fireEvent.change(screen.getByLabelText('N° de licence / adhérent'), { target: { value: 'LIC99' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(api.updateMyProfile).toHaveBeenCalled());
    expect(api.updateMyClubMembership).toHaveBeenCalledWith('demo', 'LIC99', 'session-cookie');
  });

  it('échec partiel : le profil se rebaseline même si la licence échoue', async () => {
    api.updateMyClubMembership.mockRejectedValue(new Error('Licence refusée'));
    wrap();
    fireEvent.change(await screen.findByLabelText('Téléphone'), { target: { value: '0700000000' } });
    fireEvent.change(screen.getByLabelText('N° de licence / adhérent'), { target: { value: 'LIC99' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Licence refusée');
    await waitFor(() => expect(api.updateMyProfile).toHaveBeenCalled());
    expect(screen.queryByText('Enregistré ✓')).not.toBeInTheDocument();
  });

  it('Annuler restaure aussi la licence', async () => {
    wrap();
    const input = await screen.findByLabelText('N° de licence / adhérent');
    fireEvent.change(input, { target: { value: 'LIC99' } });
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(input).toHaveValue('LIC42');
    expect(api.updateMyClubMembership).not.toHaveBeenCalled();
  });

  it('le hero porte les chips du membre (abonné, année d’adhésion)', async () => {
    api.getMyClubMembership.mockResolvedValue({
      membershipNo: 'LIC42', status: 'ACTIVE', isSubscriber: true, since: '2024-03-01T00:00:00.000Z',
    });
    wrap();
    expect(await screen.findByText('Membre depuis 2024')).toBeInTheDocument();
    expect(screen.getByText(/Abonné/)).toBeInTheDocument();
    expect(screen.getByText('Club Démo')).toBeInTheDocument(); // kicker = nom du club
  });

  it('le hero porte le badge de niveau du joueur', async () => {
    api.getMyRating.mockResolvedValue({ calibrated: true, level: 6.2, tier: 'Confirmé', isProvisional: false, reliability: 90 });
    wrap();
    expect(await screen.findByLabelText('Niveau 6.2')).toBeInTheDocument();
  });
});
