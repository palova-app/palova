import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import AdminSettingsPage from '../../../app/admin/settings/page';
import { AdminRoleContext } from '../../../lib/admin/adminRole';

const refreshMock = jest.fn();
const routerRefreshMock = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: routerRefreshMock, push: jest.fn(), replace: jest.fn() }) }));
jest.mock('../../../lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 'tok', ready: true }) }));
jest.mock('../../../lib/club/ClubProvider', () => ({
  useClub: () => ({ slug: 'demo', club: { id: 'c1' }, loading: false, refresh: refreshMock }),
}));
jest.mock('../../../lib/theme/ThemeProvider', () => ({ useTheme: () => ({ th: new Proxy({}, { get: () => '' }) }) }));
jest.mock('../../../lib/api', () => ({
  assetUrl: (p: string | null) => p,
  api: {
    adminGetClub: jest.fn(), adminUpdateClub: jest.fn().mockResolvedValue({}),
    uploadClubLogo: jest.fn().mockResolvedValue({ logoUrl: '/uploads/logos/x.png', warnings: [] }),
    deleteClubLogoVariant: jest.fn().mockResolvedValue(undefined), uploadClubCover: jest.fn(),
    adminGetSports: jest.fn().mockResolvedValue([]), getSports: jest.fn().mockResolvedValue([]),
    adminApplySportsBatch: jest.fn().mockResolvedValue([]),
  },
}));
import { api } from '../../../lib/api';
const mocked = api as jest.Mocked<typeof api>;

const CLUB = {
  id: 'c1', slug: 'demo', name: 'Démo', description: '', address: 'a', city: '', country: '',
  timezone: 'Europe/Paris', logoUrl: '', logoWideUrl: null, logoWideDarkUrl: null, coverImageUrl: null, accentColor: '#5e93da', defaultThemeMode: 'daylight',
  status: 'ACTIVE', sitePublished: true, listedInDirectory: true, listTournamentsNationally: false, showOffersPublicly: false,
  publicBookingDays: 14, memberBookingDays: 28, bookingReleaseMode: 'DAY_AT_HOUR', publicReleaseHour: 8, memberReleaseHour: 8,
  offPeakHours: null, bookingQuotas: null, playerChangeCutoffHours: 0, cancellationCutoffHours: 24,
  showOtherClubsReservations: false, refundOnCancelWithinCutoff: false, matchLeaveRefund: 'ALWAYS', levelSystemEnabled: true,
  stripeAccountId: null, stripeAccountStatus: 'ACTIVE', requireOnlinePayment: true, requireCardFingerprint: true,
  quickPaymentMethods: ['CARD'], payAtClubOnly: false,
  legalEntityName: '', legalForm: '', siret: '', vatNumber: '', legalRepresentative: '', legalEmail: '', legalPhone: '',
};

const wrap = (role: 'OWNER' | 'ADMIN' | 'STAFF' | null = 'ADMIN') =>
  render(<AdminRoleContext.Provider value={role}><AdminSettingsPage /></AdminRoleContext.Provider>);

describe('AdminSettingsPage (onglets + SaveBar)', () => {
  beforeEach(() => {
    refreshMock.mockReset();
    (mocked.adminGetClub as jest.Mock).mockClear().mockResolvedValue({ ...CLUB });
    (mocked.adminApplySportsBatch as jest.Mock).mockClear().mockResolvedValue([]);
    // Sans ce mockClear, les appels s'accumulent d'un test à l'autre et les assertions
    // sur `mock.calls[0]` relisent le PATCH d'un test précédent — ce qui rendait muet le
    // garde-fou « persists showOtherClubsReservations » plus bas.
    (mocked.adminUpdateClub as jest.Mock).mockClear();
    window.history.replaceState(null, '', '/admin/settings');
  });

  it('shows the Identité tab first and no save bar when pristine', async () => {
    wrap();
    expect(await screen.findByText('Profil')).toBeInTheDocument();
    expect(screen.queryByText('Modifications non enregistrées')).not.toBeInTheDocument();
  });

  it('l’onglet Identité rend le studio de logos (3 emplacements)', async () => {
    wrap();
    expect(await screen.findByText('Icône carrée')).toBeInTheDocument();
    expect(screen.getByText('Logotype horizontal')).toBeInTheDocument();
    expect(screen.getByText(/fond sombre/i)).toBeInTheDocument();
  });

  it('viewer STAFF : page réservée aux administrateurs, aucun fetch club', async () => {
    wrap('STAFF');
    expect(screen.getByText(/réservée aux administrateurs/i)).toBeInTheDocument();
    expect(api.adminGetClub).not.toHaveBeenCalled();
  });

  it('switches tabs and reflects the active tab in the URL', async () => {
    wrap();
    await screen.findByText('Profil');
    fireEvent.click(screen.getByRole('button', { name: 'Réservation' }));
    expect(await screen.findByText(/Réservation à l/)).toBeInTheDocument();
    expect(window.location.search).toContain('tab=reservation');
  });

  it('l’onglet Réservation affiche une explication propre au mode d’ouverture sélectionné', async () => {
    wrap();
    await screen.findByText('Profil');
    fireEvent.click(screen.getByRole('button', { name: 'Réservation' }));
    await screen.findByText(/Réservation à l/);
    expect(screen.getByText(/journée calendaire entière s’ouvre d’un coup/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Au fil de l’eau' }));
    expect(screen.getByText(/réservable en continu/)).toBeInTheDocument();
    expect(screen.queryByText(/journée calendaire entière s’ouvre d’un coup/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Fenêtre glissante' }));
    expect(screen.getByText(/avance d’un jour chaque nuit à minuit/)).toBeInTheDocument();
  });

  it('reveals the save bar on edit and saves via the global PATCH then refreshes', async () => {
    wrap();
    const nameInput = await screen.findByDisplayValue('Démo');
    fireEvent.change(nameInput, { target: { value: 'Nouveau nom' } });
    expect(await screen.findByText('Modifications non enregistrées')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(mocked.adminUpdateClub).toHaveBeenCalled());
    const body = (mocked.adminUpdateClub as jest.Mock).mock.calls[0][1];
    expect(body.name).toBe('Nouveau nom');
    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
    // La barre passe du « non enregistrées » au flash « Enregistré ✓ ».
    expect(await screen.findByText(/Enregistré/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Modifications non enregistrées')).not.toBeInTheDocument());
  });

  it('Cancel reverts the draft and hides the save bar', async () => {
    wrap();
    const nameInput = await screen.findByDisplayValue('Démo');
    fireEvent.change(nameInput, { target: { value: 'X' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Annuler' }));
    expect(screen.getByDisplayValue('Démo')).toBeInTheDocument();
    expect(screen.queryByText('Modifications non enregistrées')).not.toBeInTheDocument();
  });

  it('renders the Sports tab content when selected', async () => {
    wrap();
    await screen.findByText('Profil');
    fireEvent.click(screen.getByRole('button', { name: 'Sports' }));
    expect(await screen.findByText('Proposés par le club')).toBeInTheDocument();
    expect(window.location.search).toContain('tab=sports');
  });

  it('Sports : ajouter un sport est différé (aucun appel réseau) jusqu\'à Enregistrer', async () => {
    (mocked.getSports as jest.Mock).mockResolvedValueOnce([
      { id: 'padel', name: 'Padel', icon: null, defaultDurationsMin: [90] },
      { id: 'tennis', name: 'Tennis', icon: '🎾', defaultDurationsMin: [60] },
    ]);
    (mocked.adminGetSports as jest.Mock).mockResolvedValueOnce([
      { id: 'cs1', slotStepMin: null, durationsMin: [90], sport: { id: 'padel', key: 'padel', name: 'Padel', resourceNoun: 'Court', defaultDurationsMin: [90], surfaces: [], hasLighting: false } },
    ]);
    // Le PUT batch renvoie la liste COMPLÈTE des ClubSport du club (pas seulement le diff soumis) —
    // il faut que la réponse mockée reflète bien Tennis pour que le brouillon redevienne "propre".
    (mocked.adminApplySportsBatch as jest.Mock).mockResolvedValueOnce([
      { id: 'cs1', slotStepMin: null, durationsMin: [90], sport: { id: 'padel', key: 'padel', name: 'Padel', resourceNoun: 'Court', defaultDurationsMin: [90], surfaces: [], hasLighting: false } },
      { id: 'cs2', slotStepMin: null, durationsMin: [], sport: { id: 'tennis', key: 'tennis', name: 'Tennis', resourceNoun: 'Court', defaultDurationsMin: [60], surfaces: [], hasLighting: false } },
    ]);

    wrap();
    await screen.findByText('Profil');
    fireEvent.click(screen.getByRole('button', { name: 'Sports' }));
    fireEvent.click(await screen.findByRole('button', { name: /Tennis/ }));

    expect(await screen.findByText('Modifications non enregistrées')).toBeInTheDocument();
    expect(mocked.adminApplySportsBatch).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(mocked.adminApplySportsBatch)
      .toHaveBeenCalledWith('c1', [{ sportId: 'tennis', durationsMin: [] }], 'tok', []));
    expect(await screen.findByText(/Enregistré/)).toBeInTheDocument();
  });

  it('Sports : Annuler défait un ajout de sport sans appel réseau', async () => {
    (mocked.getSports as jest.Mock).mockResolvedValueOnce([
      { id: 'padel', name: 'Padel', icon: null, defaultDurationsMin: [90] },
      { id: 'tennis', name: 'Tennis', icon: '🎾', defaultDurationsMin: [60] },
    ]);
    (mocked.adminGetSports as jest.Mock).mockResolvedValueOnce([]);

    wrap();
    await screen.findByText('Profil');
    fireEvent.click(screen.getByRole('button', { name: 'Sports' }));
    fireEvent.click(await screen.findByRole('button', { name: /Tennis/ }));
    expect(await screen.findByText('Modifications non enregistrées')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByText('Modifications non enregistrées')).not.toBeInTheDocument();
    expect(mocked.adminApplySportsBatch).not.toHaveBeenCalled();
    // Tennis redevient proposé à l'ajout (le brouillon est revenu à la baseline vide).
    expect(await screen.findByRole('button', { name: /Tennis/ })).toBeInTheDocument();
  });

  it('Enregistrer déclenche à la fois le PATCH Club et le batch Sports quand les deux onglets sont dirty', async () => {
    (mocked.getSports as jest.Mock).mockResolvedValueOnce([
      { id: 'padel', name: 'Padel', icon: null, defaultDurationsMin: [90] },
      { id: 'tennis', name: 'Tennis', icon: '🎾', defaultDurationsMin: [60] },
    ]);
    (mocked.adminGetSports as jest.Mock).mockResolvedValueOnce([]);
    // Réponse réaliste du PUT batch (liste complète, reflète Tennis) pour que le brouillon
    // Sports redevienne propre lui aussi — sinon la barre resterait dirty après un succès réel.
    (mocked.adminApplySportsBatch as jest.Mock).mockResolvedValueOnce([
      { id: 'cs-tennis', slotStepMin: null, durationsMin: [], sport: { id: 'tennis', key: 'tennis', name: 'Tennis', resourceNoun: 'Court', defaultDurationsMin: [60], surfaces: [], hasLighting: false } },
    ]);

    wrap();
    const nameInput = await screen.findByDisplayValue('Démo');
    fireEvent.change(nameInput, { target: { value: 'Nouveau nom' } });

    fireEvent.click(screen.getByRole('button', { name: 'Sports' }));
    fireEvent.click(await screen.findByRole('button', { name: /Tennis/ }));
    expect(await screen.findByText('Modifications non enregistrées')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(mocked.adminUpdateClub).toHaveBeenCalled());
    await waitFor(() => expect(mocked.adminApplySportsBatch)
      .toHaveBeenCalledWith('c1', [{ sportId: 'tennis', durationsMin: [] }], 'tok', []));
    expect(await screen.findByText(/Enregistré/)).toBeInTheDocument();
  });

  it('un ajout de sport pendant un enregistrement Sports en vol n\'est pas silencieusement perdu (régression)', async () => {
    (mocked.getSports as jest.Mock).mockResolvedValueOnce([
      { id: 'padel', name: 'Padel', icon: null, defaultDurationsMin: [90] },
      { id: 'tennis', name: 'Tennis', icon: '🎾', defaultDurationsMin: [60] },
      { id: 'squash', name: 'Squash', icon: null, defaultDurationsMin: [45] },
    ]);
    (mocked.adminGetSports as jest.Mock).mockResolvedValueOnce([]);

    let resolveBatch: (v: unknown) => void = () => {};
    (mocked.adminApplySportsBatch as jest.Mock).mockReturnValueOnce(
      new Promise((resolve) => { resolveBatch = resolve; }),
    );

    wrap();
    await screen.findByText('Profil');
    fireEvent.click(screen.getByRole('button', { name: 'Sports' }));
    fireEvent.click(await screen.findByRole('button', { name: /Tennis/ }));
    expect(await screen.findByText('Modifications non enregistrées')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(mocked.adminApplySportsBatch).toHaveBeenCalledTimes(1));
    // Le batch en vol n'a soumis QUE Tennis (Squash n'existait pas encore dans le brouillon).
    expect((mocked.adminApplySportsBatch as jest.Mock).mock.calls[0][1]).toEqual([{ sportId: 'tennis', durationsMin: [] }]);

    // Pendant que la requête est en vol, l'utilisateur ajoute un second sport.
    fireEvent.click(await screen.findByRole('button', { name: /Squash/ }));

    // La requête se résout enfin, avec la ligne Tennis créée côté serveur (Squash n'y figure pas).
    await act(async () => {
      resolveBatch([
        { id: 'cs-tennis', slotStepMin: null, durationsMin: [], sport: { id: 'tennis', key: 'tennis', name: 'Tennis', resourceNoun: 'Court', defaultDurationsMin: [60], surfaces: [], hasLighting: false } },
      ]);
    });

    // Le Squash ajouté pendant le vol ne doit PAS être écrasé par la réponse du batch précédent :
    // la barre doit rester "non enregistrée" (pas de faux "Enregistré ✓") et Squash doit
    // toujours figurer dans le brouillon vivant (liste des sports proposés, plus dans "à ajouter").
    await waitFor(() => expect(screen.getByText('Modifications non enregistrées')).toBeInTheDocument());
    // Squash a quitté la liste « Ajouter un sport » — le seul bouton qui le nomme encore est
    // son « Retirer », dans la liste des sports proposés par le club.
    expect(screen.queryAllByRole('button', { name: /Squash/ }).map((b) => b.getAttribute('aria-label')))
      .toEqual(['Retirer Squash']);
    expect(screen.getByText('Squash')).toBeInTheDocument();
  });

  it('échec partiel : le Club se sauvegarde et se rebaseline même si le batch Sports échoue', async () => {
    (mocked.getSports as jest.Mock).mockResolvedValueOnce([
      { id: 'padel', name: 'Padel', icon: null, defaultDurationsMin: [90] },
      { id: 'tennis', name: 'Tennis', icon: '🎾', defaultDurationsMin: [60] },
    ]);
    (mocked.adminGetSports as jest.Mock).mockResolvedValueOnce([]);
    (mocked.adminApplySportsBatch as jest.Mock).mockRejectedValueOnce(new Error('Le serveur a refusé le lot'));

    wrap();
    const nameInput = await screen.findByDisplayValue('Démo');
    fireEvent.change(nameInput, { target: { value: 'Nouveau nom' } });

    fireEvent.click(screen.getByRole('button', { name: 'Sports' }));
    fireEvent.click(await screen.findByRole('button', { name: /Tennis/ }));
    expect(await screen.findByText('Modifications non enregistrées')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(mocked.adminUpdateClub).toHaveBeenCalled());
    await waitFor(() => expect(mocked.adminApplySportsBatch).toHaveBeenCalled());

    // Le Club a réussi (baseline commitée → refreshClub appelé) ; le message d'erreur du
    // batch Sports remplace le flash de succès (pas de faux « Enregistré ✓ »).
    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
    expect(await screen.findByText(/Le serveur a refusé le lot/)).toBeInTheDocument();
    expect(screen.queryByText(/^Enregistré/)).not.toBeInTheDocument();

    // Le brouillon Sports reste dirty (Tennis toujours en attente) pour permettre un nouvel essai.
    fireEvent.click(screen.getByRole('button', { name: 'Sports' }));
    expect(screen.getByText('Tennis')).toBeInTheDocument();
  });

  it('opens on the tab named in ?tab= at mount', async () => {
    window.history.replaceState(null, '', '/admin/settings?tab=visibilite');
    wrap();
    expect(await screen.findByText('Système de niveau de joueur')).toBeInTheDocument();
  });

  it('booking presets: the member "28 jours" chip is active for memberBookingDays=28', async () => {
    wrap();
    await screen.findByText('Profil');
    fireEvent.click(screen.getByRole('button', { name: 'Réservation' }));
    const chip = await screen.findByRole('button', { name: '28 jours' });
    expect(chip).toHaveAttribute('aria-pressed', 'true');
  });

  it('ne propose plus « Afficher aussi les réservations des autres clubs » (choix passé au joueur)', async () => {
    // La portée de Mon agenda (« Ce club / Tous mes clubs ») appartient désormais au joueur et
    // est mémorisée par club : le club n'a plus à en décider.
    wrap();
    await screen.findByText('Profil');
    fireEvent.click(screen.getByRole('button', { name: 'Visibilité & joueurs' }));
    await screen.findByText('Publier mes parties ouvertes sur palova.fr');
    expect(screen.queryByText('Afficher aussi les réservations des autres clubs')).not.toBeInTheDocument();
  });

  it('interrupteur « Publier mes parties ouvertes sur palova.fr » persisté via la barre Enregistrer', async () => {
    wrap();
    await screen.findByText('Profil');
    fireEvent.click(screen.getByRole('button', { name: 'Visibilité & joueurs' }));
    const toggle = await screen.findByText('Publier mes parties ouvertes sur palova.fr');
    fireEvent.click(toggle);
    fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(mocked.adminUpdateClub).toHaveBeenCalled());
    const body = (mocked.adminUpdateClub as jest.Mock).mock.calls[0][1];
    expect(body.listOpenMatchesNationally).toBe(true);
  });

  it('choisir une ambiance de fond met le brouillon à jour et l’enregistre', async () => {
    wrap();
    await screen.findByDisplayValue('Démo');
    fireEvent.click(screen.getByRole('button', { name: 'Ambiance Ardoise' }));
    expect(screen.getByRole('button', { name: 'Ambiance Ardoise' })).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByText('Modifications non enregistrées')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(mocked.adminUpdateClub).toHaveBeenCalled());
    expect((mocked.adminUpdateClub as jest.Mock).mock.calls[0][1].backgroundTint).toBe('ardoise');
  });

  it('choisir une police de titrage met le brouillon à jour et l’enregistre', async () => {
    wrap();
    await screen.findByDisplayValue('Démo');
    fireEvent.click(screen.getByRole('button', { name: 'Police Classique' }));
    expect(screen.getByRole('button', { name: 'Police Classique' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(mocked.adminUpdateClub).toHaveBeenCalled());
    expect((mocked.adminUpdateClub as jest.Mock).mock.calls[0][1].titleFont).toBe('classique');
  });

  // La typographie fait partie du thème : un club en « Néon » qui remet le thème par défaut
  // doit retrouver des titres en « Sport ». En revanche la baseline est du CONTENU (les mots
  // du club, comme son logo) et ne doit jamais être effacée par ce bouton.
  it('remettre le thème par défaut rétablit aussi la police, sans toucher à la baseline', async () => {
    wrap();
    await screen.findByDisplayValue('Démo');
    fireEvent.change(screen.getByLabelText('Baseline du club'), { target: { value: 'Le padel autrement' } });
    fireEvent.click(screen.getByRole('button', { name: 'Police Néon' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ambiance Terre' }));

    fireEvent.click(screen.getByRole('button', { name: /Revenir au thème Palova/ }));
    expect(screen.getByRole('button', { name: 'Police Sport' })).toHaveAttribute('aria-pressed', 'true');
    // Le défaut est « Brume » depuis le 2026-09-23 (le papier du tournoi étendu au site).
    expect(screen.getByRole('button', { name: 'Ambiance Brume' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Baseline du club')).toHaveValue('Le padel autrement');
  });

  it('la baseline est éditable, limitée à 60 caractères, et enregistrée', async () => {
    wrap();
    await screen.findByDisplayValue('Démo');
    const input = screen.getByLabelText('Baseline du club');
    expect(input).toHaveAttribute('maxLength', '60');
    fireEvent.change(input, { target: { value: 'Le padel autrement' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(mocked.adminUpdateClub).toHaveBeenCalled());
    expect((mocked.adminUpdateClub as jest.Mock).mock.calls[0][1].tagline).toBe('Le padel autrement');
  });
});

// ⚠️ Publier n'est pas une préférence d'affichage qu'on ajuste avant d'enregistrer : c'est un
// état du site, avec des conséquences. Il s'écrit donc IMMÉDIATEMENT, hors du brouillon
// différé — et `sitePublished` reste absent de `buildUpdateBody`, sinon `isDirty` clignoterait
// après chaque bascule (même piège que `groupChatEnabled`).
describe('AdminSettingsPage — publication du site', () => {
  const openVisibility = async (club: Record<string, unknown>) => {
    (mocked.adminGetClub as jest.Mock).mockResolvedValue(club);
    wrap();
    await screen.findByText('Profil');
    fireEvent.click(screen.getByRole('button', { name: 'Visibilité & joueurs' }));
    await screen.findByText('Publication du site');
  };

  beforeEach(() => {
    refreshMock.mockReset();
    routerRefreshMock.mockReset();
    (mocked.adminUpdateClub as jest.Mock).mockClear().mockResolvedValue({});
    (mocked.adminApplySportsBatch as jest.Mock).mockClear().mockResolvedValue([]);
    window.history.replaceState(null, '', '/admin/settings');
  });

  it('publier : écrit tout de suite, sans passer par la barre d’enregistrement', async () => {
    await openVisibility({ ...CLUB, sitePublished: false });

    fireEvent.click(screen.getByRole('button', { name: /Publier mon site/i }));

    await waitFor(() => expect(mocked.adminUpdateClub).toHaveBeenCalledWith('c1', { sitePublished: true }, 'tok'));
    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
    // Le bandeau « vous seul le voyez » vient du layout serveur : seul `router.refresh()` le
    // fait disparaître sans rechargement de page (bug du 2026-11-29).
    await waitFor(() => expect(routerRefreshMock).toHaveBeenCalled());
  });

  // ⚠️ Dépublier casse tous les liens déjà partagés (aperçus WhatsApp de tournois et d'events,
  // pages de parties ouvertes) : jamais une bascule silencieuse.
  it('dépublier : demande confirmation et nomme ce que ça casse', async () => {
    await openVisibility({ ...CLUB, sitePublished: true });

    fireEvent.click(screen.getByRole('button', { name: /Dépublier mon site/i }));

    expect(await screen.findByText(/liens déjà partagés/i)).toBeInTheDocument();
    expect(mocked.adminUpdateClub).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Dépublier' }));
    await waitFor(() => expect(mocked.adminUpdateClub).toHaveBeenCalledWith('c1', { sitePublished: false }, 'tok'));
    // Le bandeau doit aussi REVENIR tout de suite après avoir dépublié.
    await waitFor(() => expect(routerRefreshMock).toHaveBeenCalled());
  });

  it('dépublier puis renoncer : rien n’est écrit', async () => {
    await openVisibility({ ...CLUB, sitePublished: true });

    fireEvent.click(screen.getByRole('button', { name: /Dépublier mon site/i }));
    // « Retour » est le libellé d'annulation par défaut de ConfirmDialog, partout dans l'admin.
    fireEvent.click(await screen.findByRole('button', { name: 'Retour' }));

    await waitFor(() => expect(screen.queryByText(/liens déjà partagés/i)).not.toBeInTheDocument());
    expect(mocked.adminUpdateClub).not.toHaveBeenCalled();
  });

  it('la bascule ne rend pas la page « à enregistrer »', async () => {
    await openVisibility({ ...CLUB, sitePublished: false });

    fireEvent.click(screen.getByRole('button', { name: /Publier mon site/i }));
    await waitFor(() => expect(mocked.adminUpdateClub).toHaveBeenCalled());

    expect(screen.queryByRole('button', { name: 'Enregistrer' })).not.toBeInTheDocument();
  });

  // ⚠️ Le motif est la SOURCE des textes : en changer VIDE les deux champs, sinon on peut
  // enregistrer « motif = travaux » avec « Ce club prépare son espace ».
  it('changer de motif vide les deux textes et annonce le modèle', async () => {
    await openVisibility({
      ...CLUB, sitePublished: false,
      closedReason: 'COMING_SOON', closedBadge: 'Bientôt', closedMessage: 'À très vite',
    });

    fireEvent.click(screen.getByRole('radio', { name: 'En travaux' }));

    expect(screen.getByLabelText('Pastille')).toHaveValue('');
    expect(screen.getByLabelText('Message')).toHaveValue('');
    // Le modèle du nouveau motif s'annonce en placeholder : le club voit ce qui sera servi.
    expect(screen.getByLabelText('Pastille')).toHaveAttribute('placeholder', 'Site en travaux');
  });

  // Le bouton Publier/Dépublier écrit tout de suite ; les trois champs de la page fermée
  // passent, eux, par la barre d'enregistrement de la page.
  it('retoucher la pastille rend la page « à enregistrer »', async () => {
    await openVisibility({ ...CLUB, sitePublished: false, closedReason: 'MAINTENANCE', closedBadge: null, closedMessage: null });

    fireEvent.change(screen.getByLabelText('Pastille'), { target: { value: 'Fermé jusqu’au 3' } });

    expect(await screen.findByRole('button', { name: 'Enregistrer' })).toBeInTheDocument();
  });
});

// ⚠️ Cocher « Afficher mon club dans l'annuaire public » ne suffit PAS : les trois `where`
// backend (annuaire, calendrier national, parties nationales) exigent AUSSI `sitePublished`
// et le socle légal complet. Le seul écran qui l'expliquait (`LegalBanner`) n'est monté que
// sur /admin et /admin/payments — pas ici, sur l'écran où l'on coche. Un club cochait,
// enregistrait, n'apparaissait nulle part, et rien ne le lui disait.
describe('AdminSettingsPage — Visibilité : les conditions qui rendent les 3 réglages inertes', () => {
  const LEGAL_OK = {
    legalEntityName: 'Padel SAS', legalForm: 'SAS', siret: '12345678901234',
    legalRepresentative: 'A. B.', legalEmail: 'a@b.fr', legalPhone: '0600000000',
  };
  const openVisibility = async (club: Record<string, unknown>) => {
    (mocked.adminGetClub as jest.Mock).mockResolvedValue(club);
    wrap();
    await screen.findByText('Profil');
    fireEvent.click(screen.getByRole('button', { name: 'Visibilité & joueurs' }));
    await screen.findByText('Visibilité');
  };

  beforeEach(() => {
    refreshMock.mockReset();
    (mocked.adminUpdateClub as jest.Mock).mockClear().mockResolvedValue({});
    (mocked.adminApplySportsBatch as jest.Mock).mockClear().mockResolvedValue([]);
    window.history.replaceState(null, '', '/admin/settings');
  });

  it('site publié + socle complet → aucun avertissement (garde non-vacante des trois suivants)', async () => {
    await openVisibility({ ...CLUB, ...LEGAL_OK, sitePublished: true });
    expect(screen.queryByText(/aucun effet/)).not.toBeInTheDocument();
  });

  it('site non publié → le dit, et renvoie au bouton du haut de page', async () => {
    await openVisibility({ ...CLUB, ...LEGAL_OK, sitePublished: false });
    expect(screen.getByText(/aucun effet/)).toBeInTheDocument();
    expect(screen.getByText(/pas publié/)).toBeInTheDocument();
  });

  // ⚠️ Les deux conditions sont NOMMÉES SÉPARÉMENT : « publié » et « socle légal » ne sont pas
  // la même chose, et le club doit savoir laquelle des deux lui manque.
  it('socle légal incomplet → nomme les champs manquants et mène à /admin/pages', async () => {
    await openVisibility({ ...CLUB, sitePublished: true });   // CLUB porte des champs légaux vides
    expect(screen.getByText(/aucun effet/)).toBeInTheDocument();
    expect(screen.getByText(/Raison sociale/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Compléter' })).toHaveAttribute('href', '/admin/pages');
  });

  it('les deux manquent → les deux sont nommés', async () => {
    await openVisibility({ ...CLUB, sitePublished: false });
    expect(screen.getByText(/pas publié/)).toBeInTheDocument();
    expect(screen.getByText(/Raison sociale/)).toBeInTheDocument();
  });

  // Le texte d'aide de la carte ne décrivait que le PREMIER interrupteur ; les deux autres
  // publient hors du club et n'avaient aucune explication.
  it('chacun des trois interrupteurs porte sa propre explication', async () => {
    await openVisibility({ ...CLUB, ...LEGAL_OK, sitePublished: true });
    expect(screen.getByText(/introuvable depuis Palova/)).toBeInTheDocument(); // annuaire
    expect(screen.getByText(/joueurs des autres clubs/)).toBeInTheDocument(); // calendrier national
    expect(screen.getByText(/au-delà de vos adhérents/)).toBeInTheDocument(); // parties nationales
  });
});
