import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import AdminTournamentsPage from '../../../app/admin/tournaments/page';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { isoToLocalInput } from '../../../lib/datetimeLocal';

const adminGetTournaments = jest.fn();
const adminGetSports = jest.fn();
const adminGetClub = jest.fn();
const adminCreateTournament = jest.fn();
const adminUpdateTournament = jest.fn();
const adminGetReferees = jest.fn();
const adminToggleTournamentGroupChat = jest.fn();
const adminDeleteTournament = jest.fn();
const adminGetResources = jest.fn();
const adminGetCourtBlocks = jest.fn();
const adminSetCourtBlocks = jest.fn();
const adminFreeCourtConflicts = jest.fn();

const COURTS = [
  { id: 'c1', name: 'Court 1', isActive: true, clubSport: { id: 'cs-padel' } },
  { id: 'c2', name: 'Court 2', isActive: true, clubSport: { id: 'cs-padel' } },
  { id: 'c3', name: 'Court 3', isActive: false, clubSport: { id: 'cs-padel' } },
  { id: 't1', name: 'Tennis 1', isActive: true, clubSport: { id: 'cs-tennis' } },
];
const NO_BLOCKS = { resourceIds: [], fromHm: '09:00', toHm: '18:00', days: [], stale: false, blocks: [] };
const OK_RESULT = { created: 2, requested: 2, blocks: [], conflicts: [] };

jest.mock('../../../lib/api', () => ({
  api: {
    adminGetTournaments: (...a: unknown[]) => adminGetTournaments(...a),
    adminGetSports: (...a: unknown[]) => adminGetSports(...a),
    adminGetClub: (...a: unknown[]) => adminGetClub(...a),
    adminCreateTournament: (...a: unknown[]) => adminCreateTournament(...a),
    adminUpdateTournament: (...a: unknown[]) => adminUpdateTournament(...a),
    adminGetReferees: (...a: unknown[]) => adminGetReferees(...a),
    adminToggleTournamentGroupChat: (...a: unknown[]) => adminToggleTournamentGroupChat(...a),
    adminDeleteTournament: (...a: unknown[]) => adminDeleteTournament(...a),
    adminGetTournament: jest.fn(),
    adminPromoteRegistration: jest.fn(),
    adminRemoveRegistration: jest.fn(),
    adminGetResources: (...a: unknown[]) => adminGetResources(...a),
    adminGetCourtBlocks: (...a: unknown[]) => adminGetCourtBlocks(...a),
    adminSetCourtBlocks: (...a: unknown[]) => adminSetCourtBlocks(...a),
    adminFreeCourtConflicts: (...a: unknown[]) => adminFreeCourtConflicts(...a),
    adminReleaseCourtBlocks: jest.fn(),
  },
}));
jest.mock('../../../lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 'tok', ready: true }) }));
jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => ({ club: { id: 'c1', name: 'Demo', slug: 'demo', timezone: 'Europe/Paris' } }) }));
const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push, back: jest.fn() }) }));

Element.prototype.scrollIntoView = jest.fn();

function renderPage() {
  return render(<ThemeProvider><AdminTournamentsPage /></ThemeProvider>);
}

/** Remplit nom + début + limite d'inscription — dialogue déjà ouvert. Les 3 champs que le
 *  serveur rend obligatoires à la création (`validateTournamentInput`). */
function fillMinimalRequiredFields(name = 'Open test') {
  fireEvent.change(screen.getByPlaceholderText(/Open de printemps/), { target: { value: name } });
  fireEvent.click(screen.getByRole('button', { name: 'Date de début' }));
  fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
  fireEvent.click(screen.getByRole('button', { name: "Date de la limite d'inscription" }));
  fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
}

describe('Validation des champs avant envoi', () => {
  it('soumettre un formulaire vide affiche un message sous chaque champ obligatoire, sans appeler le serveur', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));

    expect(await screen.findByText('Indiquez un nom.')).toBeInTheDocument();
    expect(screen.getByText('Choisissez une date et une heure de début.')).toBeInTheDocument();
    expect(screen.getByText("Choisissez une date et une heure limite d'inscription.")).toBeInTheDocument();
    expect(adminCreateTournament).not.toHaveBeenCalled();
  });

  it('corriger les champs puis resoumettre appelle bien le serveur', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));
    await screen.findByText('Indiquez un nom.');

    fillMinimalRequiredFields();
    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));

    await waitFor(() => expect(adminCreateTournament).toHaveBeenCalled());
    expect(screen.queryByText('Indiquez un nom.')).not.toBeInTheDocument();
  });

  it('un nombre de binômes à 0 affiche le message et bloque l’envoi', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
    fillMinimalRequiredFields();
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Nb max de binômes' }), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));

    expect(await screen.findByText('Doit être ≥ 1, ou laissez vide.')).toBeInTheDocument();
    expect(adminCreateTournament).not.toHaveBeenCalled();
  });
});

beforeEach(() => {
  jest.clearAllMocks();
  adminGetTournaments.mockResolvedValue([]);
  adminGetSports.mockResolvedValue([{ id: 'cs-padel', sport: { key: 'padel', name: 'Padel' } }]);
  adminGetClub.mockResolvedValue({ stripeAccountStatus: 'NONE' });
  adminCreateTournament.mockResolvedValue({});
  adminUpdateTournament.mockResolvedValue({});
  adminGetReferees.mockResolvedValue([]);
  adminToggleTournamentGroupChat.mockResolvedValue({ ok: true });
  adminDeleteTournament.mockResolvedValue({ ok: true });
  adminGetResources.mockResolvedValue(COURTS);
  adminGetCourtBlocks.mockResolvedValue(NO_BLOCKS);
  adminSetCourtBlocks.mockResolvedValue(OK_RESULT);
  adminFreeCourtConflicts.mockResolvedValue(OK_RESULT);
});

// ⚠️ Les cases à cocher natives du formulaire sont des `SwitchRow` depuis l'harmonisation avec la
// modale du planning : rôle `switch`, nom composé du titre ET de la description, et
// `aria-disabled` au lieu de l'attribut natif. Les listes courtes et fermées (catégorie, genre)
// sont des `PillTabs` : des boutons `aria-pressed`, plus un `<select>`.
it('le formulaire Messieurs montre l’interrupteur « Ouvert aux femmes » activé par défaut', async () => {
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
  const sw = await screen.findByRole('switch', { name: /Ouvert aux femmes/ });
  expect(sw).toHaveAttribute('aria-checked', 'true');
});

it('l’interrupteur « Ouvert aux femmes » disparaît pour un tournoi Dames', async () => {
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
  await screen.findByRole('switch', { name: /Ouvert aux femmes/ }); // présent en Messieurs
  fireEvent.click(screen.getByRole('button', { name: 'Dames' }));
  await waitFor(() =>
    expect(screen.queryByRole('switch', { name: /Ouvert aux femmes/ })).not.toBeInTheDocument(),
  );
});

it('« Inscription à régler en ligne » hors d’atteinte quand Stripe est NONE', async () => {
  adminGetClub.mockResolvedValue({ stripeAccountStatus: 'NONE' });
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
  const sw = await screen.findByRole('switch', { name: /Inscription à régler en ligne/ });
  await waitFor(() => expect(sw).toHaveAttribute('aria-disabled', 'true'));
  expect(await screen.findByText(/Paiement en ligne →/)).toBeInTheDocument();
  // Le verrou tient : le tap ne coche rien.
  fireEvent.click(sw);
  expect(sw).toHaveAttribute('aria-checked', 'false');
});

it('« Inscription à régler en ligne » disponible quand Stripe est ACTIVE', async () => {
  adminGetClub.mockResolvedValue({ stripeAccountStatus: 'ACTIVE' });
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
  const sw = await screen.findByRole('switch', { name: /Inscription à régler en ligne/ });
  await waitFor(() => expect(sw).not.toHaveAttribute('aria-disabled'));
  expect(screen.queryByText(/Paiement en ligne →/)).not.toBeInTheDocument();
});

it('activer l’interrupteur et créer envoie requirePrepayment: true', async () => {
  adminGetClub.mockResolvedValue({ stripeAccountStatus: 'ACTIVE' });
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
  const cb = await screen.findByRole('switch', { name: /Inscription à régler en ligne/ });
  await waitFor(() => expect(cb).not.toHaveAttribute('aria-disabled'));
  fireEvent.click(cb);
  fillMinimalRequiredFields();
  fireEvent.click(screen.getByRole('button', { name: /Créer/ }));
  await waitFor(() => expect(adminCreateTournament).toHaveBeenCalled());
  const [, body] = adminCreateTournament.mock.calls[0];
  expect(body.requirePrepayment).toBe(true);
});

// La carte hero (`FormHero`, partagée avec la modale du planning) dit ce qui va être créé, et
// surtout SON ÉTAT DE PUBLICATION — la seule chose que ce formulaire ne disait nulle part : on
// clique « Créer (brouillon) » et rien n'annonçait que les joueurs ne le verraient pas.
describe('la carte hero', () => {
  it('suit le nom tapé et annonce que la création est un brouillon', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
    const hero = await screen.findByTestId('tournament-hero');
    expect(hero).toHaveTextContent('Nouveau tournoi');
    expect(hero).toHaveTextContent('Créé en brouillon · à publier ensuite');
    expect(hero).toHaveTextContent('Dates à choisir');

    fireEvent.change(screen.getByPlaceholderText(/Open de printemps/), { target: { value: 'Open de mai' } });
    await waitFor(() => expect(hero).toHaveTextContent('Open de mai'));
  });

  it('sur un tournoi publié, dit qu’il est visible des joueurs', async () => {
    adminGetTournaments.mockResolvedValue([
      tournament({ id: 't1', name: 'Open Test', status: 'PUBLISHED', startTime: new Date(Date.now() + 5 * 86_400_000).toISOString() }),
    ]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Modifier/ }));
    const hero = await screen.findByTestId('tournament-hero');
    expect(hero).toHaveTextContent('Publié · visible des joueurs');
  });

  // ⚠️ Le hero ne redit PAS le récap des terrains : la section « Terrains » le porte déjà, là où
  // l'on coche. Une notion, un chiffre à l'écran.
  it('ne redit pas le récap des terrains bloqués', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
    const hero = await screen.findByTestId('tournament-hero');
    expect(hero).not.toHaveTextContent(/blocage/i);
    expect(hero).not.toHaveTextContent(/Aucun terrain bloqué/);
  });
});

it('un nouveau tournoi propose le format D2 par défaut', async () => {
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
  // D2 = famille D (1 set de 9 jeux), AVEC point décisif.
  expect(await screen.findByRole('button', { name: 'D · Set de 9' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('switch', { name: /Point décisif/ })).toHaveAttribute('aria-checked', 'true');
});

it('changer de famille de format garde le point décisif courant', async () => {
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
  // Le défaut D2 porte le point décisif : il doit survivre au changement de famille (→ C2),
  // sinon on retomberait sur C1. C'est ce que `formatFor(famille, noAd courant)` garantit.
  fireEvent.click(await screen.findByRole('button', { name: 'C · 2 sets de 4 + super TB' }));
  expect(screen.getByRole('switch', { name: /Point décisif/ })).toHaveAttribute('aria-checked', 'true');
  fillMinimalRequiredFields();
  fireEvent.click(screen.getByRole('button', { name: /Créer/ }));
  await waitFor(() => expect(adminCreateTournament).toHaveBeenCalled());
  expect(adminCreateTournament).toHaveBeenCalledWith('c1', expect.objectContaining({ scoreFormat: 'C2' }), 'tok');
});

// Réglages par défaut du J/A (2026-09-29) : le choisir à la création pré-remplit SON format.
it('choisir un J/A à la création pré-remplit son format de score', async () => {
  adminGetReferees.mockResolvedValue([
    { userId: 'ja1', firstName: 'Denis', lastName: 'Fabre', avatarUrl: null, defaults: { scoreFormat: 'B1', groupChat: null } },
  ]);
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
  await screen.findByRole('option', { name: 'Denis Fabre' });
  fireEvent.change(screen.getByLabelText('Juge-arbitre'), { target: { value: 'ja1' } });
  fillMinimalRequiredFields();
  fireEvent.click(screen.getByRole('button', { name: /Créer/ }));
  await waitFor(() => expect(adminCreateTournament).toHaveBeenCalled());
  expect(adminCreateTournament).toHaveBeenCalledWith('c1', expect.objectContaining({ scoreFormat: 'B1', refereeUserId: 'ja1' }), 'tok');
});

it('décocher le point décisif redescend sur la variante sans point décisif', async () => {
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
  fireEvent.click(await screen.findByRole('switch', { name: /Point décisif/ })); // D2 → D1
  fillMinimalRequiredFields();
  fireEvent.click(screen.getByRole('button', { name: /Créer/ }));
  await waitFor(() => expect(adminCreateTournament).toHaveBeenCalled());
  expect(adminCreateTournament).toHaveBeenCalledWith('c1', expect.objectContaining({ scoreFormat: 'D1' }), 'tok');
});

it('désigne un J/A du vivier dans le formulaire → refereeUserId envoyé', async () => {
  adminGetReferees.mockResolvedValue([
    { userId: 'u1', firstName: 'Léa', lastName: 'Girard', avatarUrl: null },
    { userId: 'u2', firstName: 'Julien', lastName: 'Martin', avatarUrl: null },
  ]);
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
  const select = await screen.findByLabelText(/Juge-arbitre/i);
  await waitFor(() => expect(screen.getByRole('option', { name: 'Léa Girard' })).toBeInTheDocument());
  fireEvent.change(select, { target: { value: 'u1' } });
  fillMinimalRequiredFields();
  fireEvent.click(screen.getByRole('button', { name: /Créer/ }));
  await waitFor(() => expect(adminCreateTournament).toHaveBeenCalled());
  expect(adminCreateTournament).toHaveBeenCalledWith('c1', expect.objectContaining({ refereeUserId: 'u1' }), 'tok');
});

it('« Aucun » (défaut) envoie refereeUserId null', async () => {
  adminGetReferees.mockResolvedValue([{ userId: 'u1', firstName: 'Léa', lastName: 'Girard', avatarUrl: null }]);
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
  await screen.findByLabelText(/Juge-arbitre/i);
  fillMinimalRequiredFields();
  fireEvent.click(screen.getByRole('button', { name: /Créer/ }));
  await waitFor(() => expect(adminCreateTournament).toHaveBeenCalled());
  expect(adminCreateTournament).toHaveBeenCalledWith('c1', expect.objectContaining({ refereeUserId: null }), 'tok');
});

it('retirer le J/A après l\'avoir choisi renvoie à « Aucun » → null', async () => {
  adminGetReferees.mockResolvedValue([{ userId: 'u1', firstName: 'Léa', lastName: 'Girard', avatarUrl: null }]);
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
  const select = await screen.findByLabelText(/Juge-arbitre/i);
  await waitFor(() => expect(screen.getByRole('option', { name: 'Léa Girard' })).toBeInTheDocument());
  fireEvent.change(select, { target: { value: 'u1' } });
  fireEvent.change(select, { target: { value: '' } }); // retour à « Aucun »
  fillMinimalRequiredFields();
  fireEvent.click(screen.getByRole('button', { name: /Créer/ }));
  await waitFor(() => expect(adminCreateTournament).toHaveBeenCalled());
  expect(adminCreateTournament).toHaveBeenCalledWith('c1', expect.objectContaining({ refereeUserId: null }), 'tok');
});

// Sans cette phrase, un admin devant une liste vide n'a aucun moyen de deviner qu'il faut
// d'abord cocher « Juge-arbitre » sur une fiche membre.
it('vivier vide : « Aucun » seul + l\'aide explique comment peupler la liste', async () => {
  adminGetReferees.mockResolvedValue([]);
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
  const select = await screen.findByLabelText(/Juge-arbitre/i);
  expect(within(select as HTMLSelectElement).getAllByRole('option')).toHaveLength(1);
  expect(screen.getByRole('option', { name: 'Aucun' })).toBeInTheDocument();
  expect(screen.getByText(/Cochez « Juge-arbitre » sur la fiche d’un membre/)).toBeInTheDocument();
});

it('le vivier indisponible (API en échec) ne casse pas le formulaire', async () => {
  adminGetReferees.mockRejectedValue(new Error('BOOM'));
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
  const select = await screen.findByLabelText(/Juge-arbitre/i);
  expect(within(select as HTMLSelectElement).getAllByRole('option')).toHaveLength(1);
  fillMinimalRequiredFields();
  fireEvent.click(screen.getByRole('button', { name: /Créer/ }));
  await waitFor(() => expect(adminCreateTournament).toHaveBeenCalled());
  expect(adminCreateTournament).toHaveBeenCalledWith('c1', expect.objectContaining({ refereeUserId: null }), 'tok');
});

describe('Modifier un tournoi existant (formulaire)', () => {
  it('affiche « Modifier » sur chaque carte et pré-remplit le formulaire', async () => {
    adminGetTournaments.mockResolvedValue([
      tournament({ id: 't1', name: 'Open Test', category: 'P250', gender: 'MIXED', status: 'PUBLISHED', startTime: new Date(Date.now() + 5 * 86_400_000).toISOString(), entryFee: '12', requirePrepayment: true }),
    ]);
    adminGetClub.mockResolvedValue({ stripeAccountStatus: 'ACTIVE' });
    renderPage();

    const modifierBtn = await screen.findByRole('button', { name: /Modifier/ });
    fireEvent.click(modifierBtn);

    expect(await screen.findByText('Modifier le tournoi')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Open Test')).toBeInTheDocument();
    expect(screen.getByDisplayValue('12')).toBeInTheDocument();
    const cb = await screen.findByRole('switch', { name: /Inscription à régler en ligne/ });
    await waitFor(() => expect(cb).toHaveAttribute('aria-checked', 'true'));
  });

  // Le format de score est le sélecteur 2D partagé avec le composeur de tableau
  // (`ScoreFormatPicker`) : la FAMILLE en pastille pressée, le point décisif en interrupteur.
  // D1 = famille D sans point décisif.
  it('pré-remplit le sélecteur de format de score avec le scoreFormat du tournoi', async () => {
    adminGetTournaments.mockResolvedValue([
      tournament({ id: 't1', name: 'Open Test', category: 'P250', gender: 'MIXED', status: 'PUBLISHED', startTime: new Date(Date.now() + 5 * 86_400_000).toISOString(), scoreFormat: 'D1' }),
    ]);
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: /Modifier/ }));
    expect(await screen.findByRole('button', { name: 'D · Set de 9' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('switch', { name: /Point décisif/ })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText(/1 set de 9 jeux · repos réglementaire/)).toBeInTheDocument();
  });

  it('Enregistrer appelle adminUpdateTournament avec les champs édités', async () => {
    adminGetTournaments.mockResolvedValue([
      tournament({ id: 't1', name: 'Open Test', category: 'P250', gender: 'MIXED', status: 'PUBLISHED', startTime: new Date(Date.now() + 5 * 86_400_000).toISOString() }),
    ]);
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: /Modifier/ }));
    const nameInput = await screen.findByDisplayValue('Open Test');
    fireEvent.change(nameInput, { target: { value: 'Open Test Renommé' } });
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer/ }));

    await waitFor(() => expect(adminUpdateTournament).toHaveBeenCalled());
    const [clubId, id, body, tok] = adminUpdateTournament.mock.calls[0];
    expect(clubId).toBe('c1');
    expect(id).toBe('t1');
    expect(body.name).toBe('Open Test Renommé');
    expect(tok).toBe('tok');
    expect(adminCreateTournament).not.toHaveBeenCalled();
  });

  it.each([[1, true], [0, false]])('horaire changé avec %i inscrit(s) : prévient du mail (%s)', async (confirmedCount, shown) => {
    const start = new Date(Date.now() + 5 * 86_400_000);
    start.setHours(10, 0, 0, 0);
    adminGetTournaments.mockResolvedValue([
      tournament({ id: 't1', name: 'Open Test', status: 'PUBLISHED', startTime: start.toISOString(), confirmedCount, waitlistCount: 0 }),
    ]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Modifier/ }));
    expect(screen.queryByText(/Les inscrits recevront un mail/)).not.toBeInTheDocument();
    const hour = screen.getByLabelText('Heure de début');
    fireEvent.change(hour, { target: { value: '11:30' } });
    fireEvent.blur(hour);
    expect(screen.getByLabelText('Heure de début')).toHaveValue('11:30');
    expect(screen.queryAllByText(/Les inscrits recevront un mail/)).toHaveLength(shown ? 1 : 0);
  });

  it('« Nouveau tournoi » depuis un état d’édition repasse en mode création', async () => {
    adminGetTournaments.mockResolvedValue([
      tournament({ id: 't1', name: 'Open Test', category: 'P250', gender: 'MIXED', status: 'PUBLISHED', startTime: new Date(Date.now() + 5 * 86_400_000).toISOString() }),
    ]);
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: /Modifier/ }));
    await screen.findByText('Modifier le tournoi');
    fireEvent.click(screen.getByRole('button', { name: /Nouveau tournoi/ }));

    await waitFor(() => expect(screen.queryByText('Modifier le tournoi')).not.toBeInTheDocument());
    fillMinimalRequiredFields();
    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));
    await waitFor(() => expect(adminCreateTournament).toHaveBeenCalled());
    expect(adminUpdateTournament).not.toHaveBeenCalled();
  });
});

const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const tournament = (over: Record<string, unknown>) => ({
  id: 'x', clubId: 'c1', clubSportId: 'cs', category: 'P100', name: 'X', gender: 'MIXED',
  openToWomen: true, description: null, contactInfo: null, endTime: null,
  registrationDeadline: iso(1), maxTeams: 10, entryFee: null, requirePrepayment: false,
  confirmedCount: 0, waitlistCount: 0, ...over,
});

it('groupe les tournois par statut et montre les actions contextuelles', async () => {
  adminGetTournaments.mockResolvedValue([
    tournament({ id: 'd1', name: 'Brouillon Test', status: 'DRAFT', startTime: iso(10) }),
    tournament({ id: 'u1', name: 'A venir Test', status: 'PUBLISHED', startTime: iso(5) }),
    tournament({ id: 'p1', name: 'Passe Test', status: 'PUBLISHED', startTime: iso(-5) }),
  ]);
  renderPage();

  expect(await screen.findByText('Brouillon Test')).toBeInTheDocument();
  expect(screen.getByText('Brouillons')).toBeInTheDocument();
  expect(screen.getByText('Publiés · à venir')).toBeInTheDocument();
  expect(screen.getByText('Passés')).toBeInTheDocument();

  // Un seul « Publier » (le brouillon) ; « Annuler » a quitté la carte pour le menu ⋮. Toutes
  // les cartes portent un déclencheur ⋮ (y compris la passée, pour Gestion des binômes/Dupliquer)
  // — la vraie garantie est que « Annuler le tournoi » n'y figure QUE pour le publié à venir.
  expect(screen.getByRole('button', { name: 'Publier' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Actions — Brouillon Test' }));
  expect(await screen.findByRole('dialog', { name: 'Actions — Brouillon Test' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Annuler le tournoi' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByTestId('menu-overlay'));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Actions — Brouillon Test' })).not.toBeInTheDocument());

  fireEvent.click(screen.getByRole('button', { name: 'Actions — Passe Test' }));
  expect(await screen.findByRole('dialog', { name: 'Actions — Passe Test' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Annuler le tournoi' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByTestId('menu-overlay'));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Actions — Passe Test' })).not.toBeInTheDocument());

  fireEvent.click(screen.getByRole('button', { name: 'Actions — A venir Test' }));
  expect(await screen.findByRole('button', { name: 'Annuler le tournoi' })).toBeInTheDocument();
});

it('« Gestion des binômes » sur une carte navigue vers la console staff dédiée', async () => {
  adminGetTournaments.mockResolvedValue([
    tournament({ id: 't1', name: 'Open Test', status: 'PUBLISHED', startTime: iso(5) }),
  ]);
  renderPage();

  fireEvent.click(await screen.findByRole('button', { name: 'Gestion des binômes' }));
  expect(push).toHaveBeenCalledWith('/admin/tournaments/t1/table');
});

// ⚠️ GARDE DE POINT DE MONTAGE. Retirée le 2026-08-03, remise le 2026-09-20 : entre les deux,
// le cockpit était servi par Next, branché au backend, couvert de tests — et atteignable par
// aucun bouton. Sept semaines de code vivant et invisible.
it('« Tableaux » dans le menu ⋮ ouvre le cockpit de compétition', async () => {
  adminGetTournaments.mockResolvedValue([
    tournament({ id: 't1', name: 'Open Test', status: 'PUBLISHED', startTime: iso(5) }),
  ]);
  renderPage();

  fireEvent.click(await screen.findByRole('button', { name: 'Actions — Open Test' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Actions — Open Test' })).getByRole('button', { name: /Tableaux/ }));
  expect(push).toHaveBeenCalledWith('/admin/tournaments/t1/tableaux');
});

// Un tournoi annulé a pu être joué : son classement est la seule trace du résultat, et
// l'annulation ne doit pas l'emporter avec elle.
it('« Tableaux » reste offert sur un tournoi annulé', async () => {
  adminGetTournaments.mockResolvedValue([
    tournament({ id: 'c1t', name: 'Annule Test', status: 'CANCELLED', startTime: iso(5) }),
  ]);
  renderPage();

  fireEvent.click(await screen.findByRole('button', { name: 'Actions — Annule Test' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Actions — Annule Test' })).getByRole('button', { name: /Tableaux/ }));
  expect(push).toHaveBeenCalledWith('/admin/tournaments/c1t/tableaux');
});

it('plus de bouton « Inscrits » — tout vit dans Gestion des binômes', async () => {
  adminGetTournaments.mockResolvedValue([
    tournament({ id: 't1', name: 'Open Test', status: 'PUBLISHED', startTime: iso(5) }),
  ]);
  renderPage();
  expect(await screen.findByRole('button', { name: /gestion des binômes/i })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^inscrits$/i })).not.toBeInTheDocument();
});

it('« Annuler » un tournoi demande confirmation avant d’appeler l’API', async () => {
  adminGetTournaments.mockResolvedValue([
    tournament({ id: 'u1', name: 'A venir Test', status: 'PUBLISHED', startTime: iso(5) }),
  ]);
  renderPage();

  // « Annuler » a quitté la carte : il vit désormais dans le menu ⋮ sous « Annuler le tournoi ».
  fireEvent.click(await screen.findByRole('button', { name: 'Actions — A venir Test' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Annuler le tournoi' }));
  expect(adminUpdateTournament).not.toHaveBeenCalled();

  // Nommé explicitement (name: '') pour ne pas confondre avec la feuille ActionMenu, elle
  // aussi role="dialog" — les deux se ferment/ouvrent l'un l'autre, mais mieux vaut cibler.
  const dialog = await screen.findByRole('dialog', { name: '' });
  expect(within(dialog).getByText('A venir Test')).toBeInTheDocument();

  // Retour → aucune annulation
  fireEvent.click(within(dialog).getByRole('button', { name: 'Retour' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '' })).not.toBeInTheDocument());
  expect(adminUpdateTournament).not.toHaveBeenCalled();

  // Ré-ouvre et confirme cette fois
  fireEvent.click(screen.getByRole('button', { name: 'Actions — A venir Test' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Annuler le tournoi' }));
  fireEvent.click(within(await screen.findByRole('dialog', { name: '' })).getByRole('button', { name: 'Confirmer' }));
  await waitFor(() => expect(adminUpdateTournament).toHaveBeenCalledWith('c1', 'u1', { status: 'CANCELLED' }, 'tok'));
});

describe('Accès conservés sur brouillon/annulé (menu ⋮)', () => {
  // Avant la hiérarchisation, « Gestion des binômes » était offert sans condition sur toutes
  // les cartes. La refonte l'a masqué sur draft/cancelled — un tournoi annulé n'avait alors plus
  // aucune surface pour voir/contacter ses binômes, au moment précis où l'admin en a le plus
  // besoin (prévenir, rembourser). L'accès reste donc offert via le menu ⋮.
  it('un tournoi annulé garde l’accès à Gestion des binômes via le menu ⋮', async () => {
    adminGetTournaments.mockResolvedValue([
      tournament({ id: 'c1t', name: 'Annule Test', status: 'CANCELLED', startTime: iso(5) }),
    ]);
    renderPage();

    expect(await screen.findByText('Annule Test')).toBeInTheDocument();
    // L'action primaire a bien disparu de la carte (rien à composer une fois annulé).
    expect(screen.queryByRole('button', { name: 'Gestion des binômes' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Actions — Annule Test' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Gestion des binômes' }));
    expect(push).toHaveBeenCalledWith('/admin/tournaments/c1t/table');
  });

  it('un tournoi brouillon garde l’accès à Gestion des binômes via le menu ⋮', async () => {
    adminGetTournaments.mockResolvedValue([
      tournament({ id: 'd1t', name: 'Brouillon Test', status: 'DRAFT', startTime: iso(5) }),
    ]);
    renderPage();

    expect(await screen.findByText('Brouillon Test')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Gestion des binômes' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Actions — Brouillon Test' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Gestion des binômes' }));
    expect(push).toHaveBeenCalledWith('/admin/tournaments/d1t/table');
  });
});

it('« Republier » un tournoi annulé appelle adminUpdateTournament avec PUBLISHED', async () => {
  adminGetTournaments.mockResolvedValue([
    tournament({ id: 'c1t', name: 'Annule Test', status: 'CANCELLED', startTime: iso(5) }),
  ]);
  renderPage();

  fireEvent.click(await screen.findByRole('button', { name: 'Actions — Annule Test' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Republier' }));
  await waitFor(() =>
    expect(adminUpdateTournament).toHaveBeenCalledWith('c1', 'c1t', { status: 'PUBLISHED' }, 'tok'));
});

// T13b — la page est create-only : sans contrôle sur la carte, on ne pourrait désigner un J/A
// qu'à la seconde de la création (et jamais le remplacer, ni en donner un aux tournois existants).
// Le select est remplacé par la pastille `info` (ouvre le vivier en feuille ActionMenu) — cf.
// Task 14 : chaque test ci-dessous ouvre la pastille (« J/A : … ») au lieu de changer un <select>.
describe('J/A d’un tournoi existant (carte de la liste)', () => {
  const REFEREES = [
    { userId: 'u1', firstName: 'Léa', lastName: 'Girard', avatarUrl: null },
    { userId: 'u2', firstName: 'Julien', lastName: 'Martin', avatarUrl: null },
  ];

  it('changer le J/A appelle adminUpdateTournament avec refereeUserId', async () => {
    adminGetReferees.mockResolvedValue(REFEREES);
    adminGetTournaments.mockResolvedValue([
      tournament({ id: 'u1t', name: 'A venir Test', status: 'PUBLISHED', startTime: iso(5), refereeUserId: null }),
    ]);
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Juge-arbitre — A venir Test' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Léa Girard' }));

    await waitFor(() => expect(adminUpdateTournament).toHaveBeenCalled());
    expect(adminUpdateTournament).toHaveBeenCalledWith('c1', 'u1t', { refereeUserId: 'u1' }, 'tok');
  });

  it('choisir « Aucun » retire le J/A (null)', async () => {
    adminGetReferees.mockResolvedValue(REFEREES);
    adminGetTournaments.mockResolvedValue([
      tournament({ id: 'u1t', name: 'A venir Test', status: 'PUBLISHED', startTime: iso(5), refereeUserId: 'u1' }),
    ]);
    renderPage();

    // Libellé visible inchangé (le nom d'objet vit dans l'aria-label, pas dans le texte).
    expect(await screen.findByText('J/A : Léa Girard')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Juge-arbitre — A venir Test' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Aucun' }));

    await waitFor(() => expect(adminUpdateTournament).toHaveBeenCalled());
    expect(adminUpdateTournament).toHaveBeenCalledWith('c1', 'u1t', { refereeUserId: null }, 'tok');
  });

  it('le J/A courant du tournoi est nommé sur la pastille (deux cartes, bonne cible)', async () => {
    adminGetReferees.mockResolvedValue(REFEREES);
    adminGetTournaments.mockResolvedValue([
      tournament({ id: 'u1t', name: 'A venir Test', status: 'PUBLISHED', startTime: iso(5), refereeUserId: 'u2' }),
      tournament({ id: 'u2t', name: 'Autre Test', status: 'PUBLISHED', startTime: iso(6), refereeUserId: null }),
    ]);
    renderPage();

    // Deux cartes, deux pastilles homonymes en texte visible sans l'aria-label (« J/A : … ») —
    // le nom d'objet dans aria-label est ce qui permet de cibler la bonne.
    const pastilleA = await screen.findByRole('button', { name: 'Juge-arbitre — A venir Test' });
    expect(pastilleA).toHaveTextContent('J/A : Julien Martin');
    const pastilleB = screen.getByRole('button', { name: 'Juge-arbitre — Autre Test' });
    expect(pastilleB).toHaveTextContent('J/A : à désigner');
  });

  it('un J/A refusé par le serveur affiche un message lisible, pas le code brut', async () => {
    adminGetReferees.mockResolvedValue(REFEREES);
    adminGetTournaments.mockResolvedValue([
      tournament({ id: 'u1t', name: 'A venir Test', status: 'PUBLISHED', startTime: iso(5), refereeUserId: null }),
    ]);
    adminUpdateTournament.mockRejectedValue(new Error('REFEREE_INVALID'));
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Juge-arbitre — A venir Test' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Léa Girard' }));

    expect(await screen.findByText(/n’est pas juge-arbitre/i)).toBeInTheDocument();
    expect(screen.queryByText('REFEREE_INVALID')).not.toBeInTheDocument();
  });

  it('un tournoi annulé n’a pas de pastille J/A', async () => {
    adminGetReferees.mockResolvedValue(REFEREES);
    adminGetTournaments.mockResolvedValue([
      tournament({ id: 'c1t', name: 'Annule Test', status: 'CANCELLED', startTime: iso(5) }),
    ]);
    renderPage();

    await screen.findByText('Annule Test');
    expect(screen.queryByRole('button', { name: /^Juge-arbitre/ })).not.toBeInTheDocument();
  });

  // Le J/A garde sa mission quand on lui retire la facette (spec §4 : refereeUserId n'est pas
  // effacé, on recoche et il retrouve son tournoi). Le vivier ne le liste plus pour autant :
  // sans nom disponible (listForAdmin ne le porte pas), la pastille dirait « Aucun » — un mensonge.
  it('J/A hors vivier : la carte le signale au lieu d’afficher « à désigner »', async () => {
    adminGetReferees.mockResolvedValue(REFEREES); // u3 n'y est plus
    adminGetTournaments.mockResolvedValue([
      tournament({ id: 'u1t', name: 'A venir Test', status: 'PUBLISHED', startTime: iso(5), refereeUserId: 'u3' }),
    ]);
    renderPage();

    const pastille = await screen.findByRole('button', { name: 'Juge-arbitre — A venir Test' });
    expect(pastille).toHaveTextContent('J/A désigné');
    expect(pastille).not.toHaveTextContent('J/A : à désigner');
  });

  // Vivier en échec → on ne sait pas si le J/A a perdu sa facette ; on ne prétend donc rien,
  // mais on n'efface pas non plus sa désignation de l'écran.
  it('vivier indisponible : le J/A désigné reste visible, sans cause inventée', async () => {
    adminGetReferees.mockRejectedValue(new Error('BOOM'));
    adminGetTournaments.mockResolvedValue([
      tournament({ id: 'u1t', name: 'A venir Test', status: 'PUBLISHED', startTime: iso(5), refereeUserId: 'u2' }),
    ]);
    renderPage();

    // pas retombé sur « à désigner »
    expect(await screen.findByRole('button', { name: 'Juge-arbitre — A venir Test' })).toHaveTextContent('J/A désigné');
  });
});

// Task 16 : interrupteur « Chat de groupe » — bascule immédiate (jamais déférée à
// « Enregistrer »), même principe que setReferee ci-dessus. N'a de sens qu'en édition (id réel).
describe('Chat de groupe (bascule immédiate, édition seulement)', () => {
  it('la case n’apparaît pas en création (pas encore d’id à cibler)', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
    await screen.findByRole('switch', { name: /Inscription à régler en ligne/ });
    expect(screen.queryByRole('switch', { name: /Chat de groupe/i })).not.toBeInTheDocument();
  });

  it('en édition, reflète groupChatEnabled du tournoi', async () => {
    adminGetTournaments.mockResolvedValue([
      tournament({ id: 't1', name: 'Open Test', status: 'PUBLISHED', startTime: new Date(Date.now() + 5 * 86_400_000).toISOString(), groupChatEnabled: true }),
    ]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Modifier/ }));
    const cb = await screen.findByRole('switch', { name: /Chat de groupe/i });
    expect(cb).toHaveAttribute('aria-checked', 'true');
  });

  it('décocher appelle adminToggleTournamentGroupChat immédiatement, pas via Enregistrer', async () => {
    adminGetTournaments.mockResolvedValue([
      tournament({ id: 't1', name: 'Open Test', status: 'PUBLISHED', startTime: new Date(Date.now() + 5 * 86_400_000).toISOString(), groupChatEnabled: true }),
    ]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Modifier/ }));
    const cb = await screen.findByRole('switch', { name: /Chat de groupe/i });
    fireEvent.click(cb);
    await waitFor(() => expect(adminToggleTournamentGroupChat).toHaveBeenCalledWith('c1', 't1', false, 'tok'));
    expect(adminUpdateTournament).not.toHaveBeenCalled();
  });
});

describe('Dupliquer un tournoi', () => {
  it('ouvre le formulaire en création, nom suffixé « (copie) », dates futures', async () => {
    adminGetTournaments.mockResolvedValue([
      tournament({
        id: 't1', name: 'Open Test', category: 'P250', gender: 'MIXED', status: 'PUBLISHED',
        startTime: iso(-30), endTime: null, registrationDeadline: iso(-33), maxTeams: 16, entryFee: '20',
      }),
    ]);
    renderPage();

    // « Dupliquer » a quitté la carte pour le menu ⋮.
    fireEvent.click(await screen.findByRole('button', { name: 'Actions — Open Test' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Dupliquer' }));

    // mode création (pas édition)
    expect(screen.queryByText('Modifier le tournoi')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Créer/ })).toBeInTheDocument();
    // nom copié + suffixe
    expect(screen.getByDisplayValue('Open Test (copie)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));
    await waitFor(() => expect(adminCreateTournament).toHaveBeenCalled());
    expect(adminUpdateTournament).not.toHaveBeenCalled();
    const [, body] = adminCreateTournament.mock.calls[0];
    expect(body.name).toBe('Open Test (copie)');
    expect(body.category).toBe('P250');
    expect(body.maxTeams).toBe(16);
    expect(new Date(body.registrationDeadline).getTime()).toBeGreaterThan(Date.now());
    expect(new Date(body.startTime).getTime()).toBeGreaterThan(Date.now());
  });

  it('ne copie pas le prépaiement quand Stripe est inactif', async () => {
    adminGetClub.mockResolvedValue({ stripeAccountStatus: 'NONE' });
    adminGetTournaments.mockResolvedValue([
      tournament({
        id: 't1', name: 'Open Test', status: 'PUBLISHED',
        startTime: iso(-30), registrationDeadline: iso(-33), requirePrepayment: true,
      }),
    ]);
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Actions — Open Test' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Dupliquer' }));
    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));
    await waitFor(() => expect(adminCreateTournament).toHaveBeenCalled());
    const [, body] = adminCreateTournament.mock.calls[0];
    expect(body.requirePrepayment).toBe(false);
  });

  it('ne copie pas un J/A absent du vivier', async () => {
    adminGetReferees.mockResolvedValue([{ userId: 'u1', firstName: 'Léa', lastName: 'Girard', avatarUrl: null }]);
    adminGetTournaments.mockResolvedValue([
      tournament({
        id: 't1', name: 'Open Test', status: 'PUBLISHED',
        startTime: iso(-30), registrationDeadline: iso(-33), refereeUserId: 'u9', // hors vivier
      }),
    ]);
    renderPage();

    // s'assurer que le vivier est chargé avant de dupliquer (la pastille dit « J/A désigné »
    // qu'il soit chargé ou pas — muette sur ce point ; on ouvre donc la feuille du vivier, qui
    // liste Léa Girard une fois le fetch résolu, puis on la referme sans rien changer).
    fireEvent.click(await screen.findByRole('button', { name: 'Juge-arbitre — Open Test' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Léa Girard' })).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('menu-overlay'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Léa Girard' })).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Actions — Open Test' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Dupliquer' }));
    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));
    await waitFor(() => expect(adminCreateTournament).toHaveBeenCalled());
    const [, body] = adminCreateTournament.mock.calls[0];
    expect(body.refereeUserId).toBeNull();
    expect(adminUpdateTournament).not.toHaveBeenCalled(); // le voile n'a pas déclenché setReferee
  });
});

describe('actions hiérarchisées', () => {
  const aVenir = () => tournament({ id: 't1', name: 'Open Test', status: 'PUBLISHED', startTime: iso(5) });

  it('« Dupliquer » n’est plus sur la carte mais dans le menu ⋮', async () => {
    adminGetTournaments.mockResolvedValue([aVenir()]);
    renderPage();
    await screen.findByText('Open Test');
    expect(screen.queryByRole('button', { name: 'Dupliquer' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Actions — Open Test' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Dupliquer' }));
    expect(await screen.findByRole('dialog', { name: 'Nouveau tournoi' })).toBeInTheDocument();
    expect(screen.getByDisplayValue('Open Test (copie)')).toBeInTheDocument();
  });

  it('sans J/A, la pastille annonce « à désigner »', async () => {
    adminGetTournaments.mockResolvedValue([aVenir()]);
    renderPage();
    expect(await screen.findByRole('button', { name: 'Juge-arbitre — Open Test' })).toHaveTextContent('J/A : à désigner');
  });

  it('la pastille ouvre le vivier et désigne un J/A', async () => {
    adminGetReferees.mockResolvedValue([{ userId: 'u9', firstName: 'Marie', lastName: 'Durand', avatarUrl: null }]);
    adminGetTournaments.mockResolvedValue([aVenir()]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Juge-arbitre — Open Test' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Marie Durand' }));
    await waitFor(() =>
      expect(adminUpdateTournament).toHaveBeenCalledWith('c1', 't1', { refereeUserId: 'u9' }, 'tok'));
  });

  it('un J/A hors vivier n’est pas annoncé « à désigner »', async () => {
    // Le J/A garde sa mission si on lui retire la facette : il n'est plus dans le vivier, et
    // listForAdmin ne renvoie pas son nom (findMany sans include) → libelle neutre.
    adminGetReferees.mockResolvedValue([]);
    adminGetTournaments.mockResolvedValue([
      tournament({ id: 't1', name: 'Open Test', status: 'PUBLISHED', startTime: iso(5), refereeUserId: 'u-parti' }),
    ]);
    renderPage();
    const pastille = await screen.findByRole('button', { name: 'Juge-arbitre — Open Test' });
    expect(pastille).toHaveTextContent('J/A désigné');
    expect(pastille).not.toHaveTextContent('J/A : à désigner');
  });
});

it('« Nouveau tournoi » ouvre un dialogue', async () => {
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
  expect(await screen.findByRole('dialog', { name: 'Nouveau tournoi' })).toBeInTheDocument();
});

it('l’échec d’enregistrement s’affiche DANS le dialogue, pas derrière le voile', async () => {
  adminGetTournaments.mockResolvedValue([
    tournament({ id: 't1', name: 'Open Test', status: 'PUBLISHED', startTime: iso(5) }),
  ]);
  adminUpdateTournament.mockRejectedValue(new Error('REFEREE_INVALID'));
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier' }));
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  const dlg = await screen.findByRole('dialog', { name: 'Modifier le tournoi' });
  expect(await within(dlg).findByRole('alert')).toHaveTextContent('Ce membre n’est pas juge-arbitre.');
});

describe('AdminTournaments — Début/Fin/Limite (TimeField)', () => {
  it('les 6 déclencheurs (3 dates + 3 heures) ont chacun un nom accessible propre', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
    expect(screen.getByRole('button', { name: 'Date de début' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Heure de début' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Date de fin' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Heure de fin' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Date de la limite d'inscription" })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: "Heure de la limite d'inscription" })).toBeInTheDocument();
  });

  it('taper une heure au clavier (ex. "930") normalise en 09:30 et part telle quelle à la création', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
    fireEvent.change(screen.getByPlaceholderText('Open de printemps'), { target: { value: 'Open test' } });

    fireEvent.click(screen.getByRole('button', { name: 'Date de début' }));
    fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
    const startTimeInput = screen.getByRole('textbox', { name: 'Heure de début' });
    fireEvent.change(startTimeInput, { target: { value: '930' } });
    fireEvent.blur(startTimeInput);
    expect(startTimeInput).toHaveValue('09:30');

    fireEvent.click(screen.getByRole('button', { name: "Date de la limite d'inscription" }));
    fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));

    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));
    await waitFor(() => expect(adminCreateTournament).toHaveBeenCalled());
    const [, body] = adminCreateTournament.mock.calls[0];
    expect(isoToLocalInput(body.startTime).slice(11)).toBe('09:30');
  });
});

// Recette du 8 août : le pied du dialogue affichait littéralement « VALIDATION_ERROR », et
// aucun menu ne proposait de supprimer un tournoi (la route existait, branchée nulle part).
describe('Erreurs serveur en français', () => {
  it('un formulaire refusé par le serveur (après validation client) affiche une phrase, pas le code VALIDATION_ERROR', async () => {
    adminCreateTournament.mockRejectedValue(new Error('VALIDATION_ERROR'));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
    fillMinimalRequiredFields();
    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));

    const dialog = await screen.findByRole('dialog', { name: 'Nouveau tournoi' });
    await waitFor(() => expect(within(dialog).getByText(/vérifiez/i)).toBeInTheDocument());
    expect(within(dialog).queryByText('VALIDATION_ERROR')).not.toBeInTheDocument();
  });
});

describe('Supprimer un tournoi', () => {
  const vierge = (over: Record<string, unknown> = {}) =>
    tournament({ id: 'z1', name: 'Zero Inscrit', status: 'DRAFT', startTime: iso(9), ...over });

  it('« Supprimer » est dans le ⋮ d’un tournoi sans inscrit et demande confirmation', async () => {
    adminGetTournaments.mockResolvedValue([vierge()]);
    renderPage();
    await screen.findByText('Zero Inscrit');

    fireEvent.click(screen.getByRole('button', { name: 'Actions — Zero Inscrit' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Supprimer' }));
    expect(adminDeleteTournament).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Supprimer' }));
    await waitFor(() => expect(adminDeleteTournament).toHaveBeenCalledWith('c1', 'z1', 'tok'));
  });

  it('« Supprimer » reste absent dès qu’il y a un inscrit — même en attente', async () => {
    adminGetTournaments.mockResolvedValue([vierge({ waitlistCount: 1 })]);
    renderPage();
    await screen.findByText('Zero Inscrit');
    fireEvent.click(screen.getByRole('button', { name: 'Actions — Zero Inscrit' }));
    await screen.findByRole('button', { name: 'Dupliquer' });
    expect(screen.queryByRole('button', { name: 'Supprimer' })).not.toBeInTheDocument();
  });

  it('une inscription arrivée entre-temps donne un refus lisible, pas HAS_REGISTRATIONS', async () => {
    adminGetTournaments.mockResolvedValue([vierge()]);
    adminDeleteTournament.mockRejectedValue(new Error('HAS_REGISTRATIONS'));
    renderPage();
    await screen.findByText('Zero Inscrit');

    fireEvent.click(screen.getByRole('button', { name: 'Actions — Zero Inscrit' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Supprimer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Supprimer' }));
    expect(await screen.findByText(/annulez-le plutôt/i)).toBeInTheDocument();
  });
});

// ⚠️ Une panne de chargement ne doit JAMAIS se lire comme « le club n'a rien ». Constaté au
// balayage du 2026-08-10 : la page annonçait « Aucun tournoi. » à un club qui en a 23, parce
// que le `.catch` posait une liste vide. Le gérant conclut que ses tournois ont disparu.
describe('échec de chargement', () => {
  it('annonce l’échec et propose de réessayer, au lieu de « Aucun tournoi. »', async () => {
    adminGetTournaments.mockRejectedValue(new Error('boom'));
    renderPage();
    expect(await screen.findByText(/n’ont pas pu être chargés|n'ont pas pu être chargés/i)).toBeInTheDocument();
    expect(screen.queryByText('Aucun tournoi.')).not.toBeInTheDocument();
  });

  it('« Réessayer » relance l’appel, et la liste s’affiche si ça repasse', async () => {
    adminGetTournaments.mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue([{
        id: 't1', name: 'Open du club', status: 'PUBLISHED', category: 'P100', kind: 'MEN',
        startTime: '2099-06-22T08:00:00.000Z', endTime: '2099-06-22T18:00:00.000Z',
        registrationDeadline: '2099-06-20T20:00:00.000Z', maxTeams: 16, price: '25.00',
        registrationsCount: 0, waitlistCount: 0, refereeUserId: null, groupChatEnabled: false,
        openToWomen: true, clubSportId: 'cs-padel', drawStatus: 'NONE',
      }]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Réessayer/ }));
    expect(await screen.findByText('Open du club')).toBeInTheDocument();
  });
});

/**
 * Ouvre « Nouveau tournoi » et renseigne les deux dates — sans elles, pas de section Terrains.
 * `DateField` est un calendrier maison (déclencheur `role="button"`, pas un input natif) : on
 * choisit « Aujourd'hui » pour les deux, ce qui suffit à donner un jour non vide à `localDays`
 * (et pose l'heure par défaut du champ, sans avoir à toucher les champs Heure).
 */
async function openFormWithDates() {
  fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Date de début' }));
  fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
  fireEvent.click(screen.getByRole('button', { name: 'Date de fin' }));
  fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
  fireEvent.click(screen.getByRole('button', { name: "Date de la limite d'inscription" }));
  fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
}

describe('AdminTournaments — terrains bloqués', () => {
  it('n offre que les terrains ACTIFS du sport du tournoi', async () => {
    renderPage();
    await openFormWithDates();
    expect(await screen.findByRole('button', { name: 'Court 1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Court 2' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Court 3' })).not.toBeInTheDocument();  // inactif
    expect(screen.queryByRole('button', { name: 'Tennis 1' })).not.toBeInTheDocument(); // autre sport
  });

  it('sans heure de fin, demande de la renseigner au lieu d offrir des puces', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Nouveau tournoi/ }));
    expect(await screen.findByText(/Indiquez une heure de fin/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Court 1' })).not.toBeInTheDocument();
  });

  it('enregistrer cree le tournoi PUIS pose les blocages sur son id', async () => {
    adminCreateTournament.mockResolvedValue({ id: 't-new' });
    renderPage();
    await openFormWithDates();
    fireEvent.change(screen.getByPlaceholderText('Open de printemps'), { target: { value: 'Open' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Court 1' }));
    fireEvent.click(screen.getByRole('button', { name: /Créer \(brouillon\)/ }));

    await waitFor(() => expect(adminSetCourtBlocks).toHaveBeenCalledWith(
      'c1', 'tournaments', 't-new', { resourceIds: ['c1'], fromHm: '09:00', toHm: '18:00' }, 'tok',
    ));
  });

  it('ne pose rien a la creation si aucun terrain n est coche', async () => {
    adminCreateTournament.mockResolvedValue({ id: 't-new' });
    renderPage();
    await openFormWithDates();
    fireEvent.change(screen.getByPlaceholderText('Open de printemps'), { target: { value: 'Open' } });
    fireEvent.click(screen.getByRole('button', { name: /Créer \(brouillon\)/ }));

    await waitFor(() => expect(adminCreateTournament).toHaveBeenCalled());
    expect(adminSetCourtBlocks).not.toHaveBeenCalled();
  });

  it('des conflits gardent le dialogue OUVERT et les nomment', async () => {
    adminCreateTournament.mockResolvedValue({ id: 't-new' });
    adminSetCourtBlocks.mockResolvedValue({
      created: 1, requested: 2, blocks: [],
      conflicts: [{
        resourceId: 'c2', startTime: '2026-03-14T08:00:00.000Z', endTime: '2026-03-14T09:30:00.000Z',
        reservationId: 'r-marc', status: 'CONFIRMED', holderName: 'Marc Dupont', playerCount: 1, paidCents: 2500,
      }],
    });
    renderPage();
    await openFormWithDates();
    fireEvent.change(screen.getByPlaceholderText('Open de printemps'), { target: { value: 'Open' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Court 1' }));
    fireEvent.click(screen.getByRole('button', { name: /Créer \(brouillon\)/ }));

    expect(await screen.findByText(/Marc Dupont/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Libérer ces créneaux/ })).toBeInTheDocument();
  });

  it('« Liberer ces creneaux » n envoie que les identifiants affiches', async () => {
    adminCreateTournament.mockResolvedValue({ id: 't-new' });
    adminSetCourtBlocks.mockResolvedValue({
      created: 1, requested: 2, blocks: [],
      conflicts: [{
        resourceId: 'c2', startTime: '2026-03-14T08:00:00.000Z', endTime: '2026-03-14T09:30:00.000Z',
        reservationId: 'r-marc', status: 'CONFIRMED', holderName: 'Marc Dupont', playerCount: 1, paidCents: 2500,
      }],
    });
    renderPage();
    await openFormWithDates();
    fireEvent.change(screen.getByPlaceholderText('Open de printemps'), { target: { value: 'Open' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Court 1' }));
    fireEvent.click(screen.getByRole('button', { name: /Créer \(brouillon\)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Libérer ces créneaux/ }));

    await waitFor(() => expect(adminFreeCourtConflicts).toHaveBeenCalledWith(
      'c1', 'tournaments', 't-new', ['r-marc'],
      { resourceIds: ['c1'], fromHm: '09:00', toHm: '18:00' }, 'tok',
    ));
  });

  it('un echec des terrains recharge QUAND MEME la liste (le tournoi existe deja)', async () => {
    adminCreateTournament.mockResolvedValue({ id: 't-new' });
    adminSetCourtBlocks.mockRejectedValue(new Error('END_TIME_REQUIRED'));
    renderPage();
    await waitFor(() => expect(adminGetTournaments).toHaveBeenCalledTimes(1));
    await openFormWithDates();
    fireEvent.change(screen.getByPlaceholderText('Open de printemps'), { target: { value: 'Open' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Court 1' }));
    fireEvent.click(screen.getByRole('button', { name: /Créer \(brouillon\)/ }));

    expect(await screen.findByText(/heure de fin/i)).toBeInTheDocument();
    await waitFor(() => expect(adminGetTournaments.mock.calls.length).toBeGreaterThan(1));
  });

  it('le menu ⋮ ouvre « Terrains » et charge l etat courant', async () => {
    adminGetTournaments.mockResolvedValue([{
      id: 't1', clubSportId: 'cs-padel', name: 'Open', category: 'P100', gender: 'MEN', openToWomen: true,
      description: null, contactInfo: null, refereeUserId: null,
      startTime: new Date(Date.now() + 86400_000).toISOString(),
      endTime: new Date(Date.now() + 90000_000).toISOString(),
      registrationDeadline: new Date(Date.now() + 3600_000).toISOString(),
      maxTeams: null, entryFee: null, status: 'PUBLISHED', confirmedCount: 0, waitlistCount: 0,
    }]);
    adminGetCourtBlocks.mockResolvedValue({ ...NO_BLOCKS, resourceIds: ['c1'], days: ['2026-03-14'] });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions — Open' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Actions — Open' })).getByRole('button', { name: /Terrains/ }));

    await waitFor(() => expect(adminGetCourtBlocks).toHaveBeenCalledWith('c1', 'tournaments', 't1', 'tok'));
  });
});
