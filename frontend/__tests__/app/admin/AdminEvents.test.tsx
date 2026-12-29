import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import AdminEventsPage from '../../../app/admin/events/page';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

Element.prototype.scrollIntoView = jest.fn();

// Fabrique d'event pour les nouveaux tests (formulaire en dialogue) — les cas existants
// continuent de répéter leurs littéraux, ils y viendront au fil de l'eau.
const clubEvent = (over: Record<string, unknown> = {}) => ({
  id: 'ev1', name: 'Mêlée du jeudi', kind: 'MELEE', status: 'PUBLISHED',
  startTime: new Date(Date.now() + 86400_000).toISOString(), endTime: null,
  registrationDeadline: new Date(Date.now() + 3600_000).toISOString(),
  capacity: null, price: null, memberOnly: true, confirmedCount: 0, waitlistCount: 0, ...over,
});

const adminGetEvents = jest.fn();
const adminGetClub = jest.fn();
const adminCreateEvent = jest.fn();
const adminUpdateEvent = jest.fn();
const adminDeleteEvent = jest.fn();
const adminCreateEventSeries = jest.fn();
const adminExtendEventSeries = jest.fn();
const adminCancelEventSeries = jest.fn();
const adminGetEventSeries = jest.fn();
const adminExcludeEventSeriesPeriod = jest.fn();
const adminToggleEventGroupChat = jest.fn();
const adminGetOrganizers = jest.fn();
const adminGetEvent = jest.fn();
const adminGetResources = jest.fn();
const adminGetCourtBlocks = jest.fn();
const adminSetCourtBlocks = jest.fn();
const adminFreeCourtConflicts = jest.fn();
const adminSetSeriesCourtBlocks = jest.fn();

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
    adminGetEvents: (...a: unknown[]) => adminGetEvents(...a),
    adminGetClub: (...a: unknown[]) => adminGetClub(...a),
    adminCreateEvent: (...a: unknown[]) => adminCreateEvent(...a),
    adminUpdateEvent: (...a: unknown[]) => adminUpdateEvent(...a),
    adminDeleteEvent: (...a: unknown[]) => adminDeleteEvent(...a),
    adminCreateEventSeries: (...a: unknown[]) => adminCreateEventSeries(...a),
    adminExtendEventSeries: (...a: unknown[]) => adminExtendEventSeries(...a),
    adminCancelEventSeries: (...a: unknown[]) => adminCancelEventSeries(...a),
    adminGetEventSeries: (...a: unknown[]) => adminGetEventSeries(...a),
    adminExcludeEventSeriesPeriod: (...a: unknown[]) => adminExcludeEventSeriesPeriod(...a),
    adminToggleEventGroupChat: (...a: unknown[]) => adminToggleEventGroupChat(...a),
    adminGetOrganizers: (...a: unknown[]) => adminGetOrganizers(...a),
    adminGetEvent: (...a: unknown[]) => adminGetEvent(...a),
    adminPromoteEventRegistration: jest.fn(),
    adminRemoveEventRegistration: jest.fn(),
    adminGetResources: (...a: unknown[]) => adminGetResources(...a),
    adminGetCourtBlocks: (...a: unknown[]) => adminGetCourtBlocks(...a),
    adminSetCourtBlocks: (...a: unknown[]) => adminSetCourtBlocks(...a),
    adminFreeCourtConflicts: (...a: unknown[]) => adminFreeCourtConflicts(...a),
    adminReleaseCourtBlocks: jest.fn(),
    adminSetSeriesCourtBlocks: (...a: unknown[]) => adminSetSeriesCourtBlocks(...a),
  },
}));
jest.mock('../../../lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 'tok', ready: true }) }));
jest.mock('../../../lib/club/ClubProvider', () => ({
  useClub: () => ({
    club: { id: 'c1', name: 'Demo', slug: 'demo', timezone: 'Europe/Paris', clubSports: [] },
  }),
}));

function renderPage() {
  return render(<ThemeProvider><AdminEventsPage /></ThemeProvider>);
}

/** Remplit nom + début + limite d'inscription — dialogue déjà ouvert. Les 3 champs que le
 *  serveur rend obligatoires à la création ponctuelle (`validateEventInput`). Ne coche pas la
 *  récurrence : les tests qui en ont besoin la togglent eux-mêmes après appel. */
function fillMinimalRequiredFields(name = 'Mêlée') {
  fireEvent.change(screen.getByPlaceholderText(/Mêlée du vendredi/), { target: { value: name } });
  fireEvent.click(screen.getByRole('button', { name: 'Date de début' }));
  fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
  fireEvent.click(screen.getByRole('button', { name: "Date de la limite d'inscription" }));
  fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
}

describe('Validation des champs avant envoi', () => {
  it('soumettre un formulaire vide affiche un message sous chaque champ obligatoire, sans appeler le serveur', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Nouvelle animation/ }));
    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));

    expect(await screen.findByText('Indiquez un nom.')).toBeInTheDocument();
    expect(screen.getByText('Choisissez une date et une heure de début.')).toBeInTheDocument();
    expect(screen.getByText("Choisissez une date et une heure limite d'inscription.")).toBeInTheDocument();
    expect(adminCreateEvent).not.toHaveBeenCalled();
  });

  it('en mode récurrent, la limite d’inscription n’est pas exigée', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Nouvelle animation/ }));
    fireEvent.click(await screen.findByRole('switch', { name: /Se répète chaque semaine/i }));
    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));

    expect(await screen.findByText('Indiquez un nom.')).toBeInTheDocument();
    expect(screen.queryByText("Choisissez une date et une heure limite d'inscription.")).not.toBeInTheDocument();
  });

  it('un nombre de places à 0 affiche le message et bloque l’envoi', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Nouvelle animation/ }));
    fillMinimalRequiredFields();
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Nb de places' }), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));

    expect(await screen.findByText('Doit être ≥ 1, ou laissez vide.')).toBeInTheDocument();
    expect(adminCreateEvent).not.toHaveBeenCalled();
  });
});

beforeEach(() => {
  jest.clearAllMocks();
  adminGetEvents.mockResolvedValue([]);
  adminGetClub.mockResolvedValue({ stripeAccountStatus: 'NONE' });
  adminCreateEvent.mockResolvedValue({});
  adminUpdateEvent.mockResolvedValue({});
  adminDeleteEvent.mockResolvedValue({});
  adminCreateEventSeries.mockResolvedValue({ seriesId: 'series-1', created: 4, excluded: 0 });
  adminExtendEventSeries.mockResolvedValue({ created: 2, excluded: 0 });
  adminCancelEventSeries.mockResolvedValue({ cancelled: 2 });
  adminGetEventSeries.mockResolvedValue({ excludedDates: [] });
  adminExcludeEventSeriesPeriod.mockResolvedValue({ cancelled: 0 });
  adminToggleEventGroupChat.mockResolvedValue({ ok: true });
  adminGetOrganizers.mockResolvedValue([]);
  adminGetEvent.mockResolvedValue({ event: clubEvent(), registrations: [] });
  adminGetResources.mockResolvedValue(COURTS);
  adminGetCourtBlocks.mockResolvedValue(NO_BLOCKS);
  adminSetCourtBlocks.mockResolvedValue(OK_RESULT);
  adminFreeCourtConflicts.mockResolvedValue(OK_RESULT);
  adminSetSeriesCourtBlocks.mockResolvedValue({ createdSeries: [{ resourceId: 'c1', seriesId: 'b1', created: 3, skipped: [] }] });
});

it('affiche le formulaire au clic sur « Nouvelle animation »', async () => {
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /Nouvelle animation/ }));
  expect(await screen.findByPlaceholderText(/Mêlée du vendredi/)).toBeInTheDocument();
});

it('case « Inscription à régler en ligne » désactivée quand Stripe est NONE', async () => {
  adminGetClub.mockResolvedValue({ stripeAccountStatus: 'NONE' });
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /Nouvelle animation/ }));
  const cb = await screen.findByRole('switch', { name: /Inscription à régler en ligne/ });
  await waitFor(() => expect(cb).toHaveAttribute('aria-disabled', 'true'));
  expect(await screen.findByText(/Paiement en ligne →/)).toBeInTheDocument();
});

it('case « Inscription à régler en ligne » activée quand Stripe est ACTIVE', async () => {
  adminGetClub.mockResolvedValue({ stripeAccountStatus: 'ACTIVE' });
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /Nouvelle animation/ }));
  const cb = await screen.findByRole('switch', { name: /Inscription à régler en ligne/ });
  await waitFor(() => expect(cb).not.toHaveAttribute('aria-disabled'));
  expect(screen.queryByText(/Paiement en ligne →/)).not.toBeInTheDocument();
});

it('cocher la case et créer envoie requirePrepayment: true', async () => {
  adminGetClub.mockResolvedValue({ stripeAccountStatus: 'ACTIVE' });
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: /Nouvelle animation/ }));
  const cb = await screen.findByRole('switch', { name: /Inscription à régler en ligne/ });
  await waitFor(() => expect(cb).not.toHaveAttribute('aria-disabled'));
  fireEvent.click(cb);
  fillMinimalRequiredFields();
  fireEvent.click(screen.getByRole('button', { name: /Créer/ }));
  await waitFor(() => expect(adminCreateEvent).toHaveBeenCalled());
  const [, body] = adminCreateEvent.mock.calls[0];
  expect(body.requirePrepayment).toBe(true);
});

it('supprimer un event (0 inscrit) demande confirmation avant d\'appeler l\'API', async () => {
  const existingEvent = {
    id: 'ev1', name: 'Mêlée test', kind: 'MELEE', description: '', status: 'DRAFT',
    startTime: '2026-07-01T10:00:00Z', endTime: null, registrationDeadline: '2026-06-30T10:00:00Z',
    capacity: null, price: null, memberOnly: false, clubSportId: null,
    requirePrepayment: false, confirmedCount: 0, waitlistCount: 0,
  };
  adminGetEvents.mockResolvedValue([existingEvent]);
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: 'Actions — Mêlée test' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Supprimer' }));
  expect(adminDeleteEvent).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Supprimer' }));
  await waitFor(() => expect(adminDeleteEvent).toHaveBeenCalledWith('c1', 'ev1', 'tok'));
});

it('éditer un event charge requirePrepayment depuis l\'event existant', async () => {
  adminGetClub.mockResolvedValue({ stripeAccountStatus: 'ACTIVE' });
  const existingEvent = {
    id: 'ev1', name: 'Mêlée test', kind: 'MELEE', description: '', status: 'DRAFT',
    startTime: '2026-07-01T10:00:00Z', endTime: null, registrationDeadline: '2026-06-30T10:00:00Z',
    capacity: null, price: null, memberOnly: false, clubSportId: null,
    requirePrepayment: true, confirmedCount: 0, waitlistCount: 0,
  };
  adminGetEvents.mockResolvedValue([existingEvent]);
  renderPage();
  const modifierBtn = await screen.findByRole('button', { name: /Modifier/ });
  fireEvent.click(modifierBtn);
  const cb = await screen.findByRole('switch', { name: /Inscription à régler en ligne/ });
  await waitFor(() => expect(cb).toHaveAttribute('aria-checked', 'true'));
});

// Task 16 : interrupteur « Chat de groupe » — bascule immédiate (jamais déférée à
// « Enregistrer »), même principe que sur /admin/tournaments. N'a de sens qu'en édition.
describe('Chat de groupe (bascule immédiate, édition seulement)', () => {
  const existingEvent = {
    id: 'ev1', name: 'Mêlée test', kind: 'MELEE', description: '', status: 'DRAFT',
    startTime: '2026-07-01T10:00:00Z', endTime: null, registrationDeadline: '2026-06-30T10:00:00Z',
    capacity: null, price: null, memberOnly: false, clubSportId: null,
    requirePrepayment: false, confirmedCount: 0, waitlistCount: 0, groupChatEnabled: true,
  };

  it('la case n’apparaît pas en création (pas encore d’id à cibler)', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Nouvelle animation/ }));
    await screen.findByRole('switch', { name: /Inscription à régler en ligne/ });
    expect(screen.queryByRole('switch', { name: /Chat de groupe/i })).not.toBeInTheDocument();
  });

  it('en édition, reflète groupChatEnabled de l’event', async () => {
    adminGetEvents.mockResolvedValue([existingEvent]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Modifier/ }));
    const cb = await screen.findByRole('switch', { name: /Chat de groupe/i });
    expect(cb).toHaveAttribute('aria-checked', 'true');
  });

  it('décocher appelle adminToggleEventGroupChat immédiatement, pas via Enregistrer', async () => {
    adminGetEvents.mockResolvedValue([existingEvent]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Modifier/ }));
    const cb = await screen.findByRole('switch', { name: /Chat de groupe/i });
    fireEvent.click(cb);
    await waitFor(() => expect(adminToggleEventGroupChat).toHaveBeenCalledWith('c1', 'ev1', false, 'tok'));
    expect(adminUpdateEvent).not.toHaveBeenCalled();
  });
});

describe('récurrence hebdomadaire', () => {
  it('la case « Se répète chaque semaine » est décochée par défaut : soumission = adminCreateEvent', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Nouvelle animation/ }));
    fillMinimalRequiredFields();
    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));
    await waitFor(() => expect(adminCreateEvent).toHaveBeenCalled());
    expect(adminCreateEventSeries).not.toHaveBeenCalled();
  });

  it('cocher la case affiche les champs de récurrence (jour, date de fin, délai de clôture)', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Nouvelle animation/ }));
    fireEvent.click(await screen.findByRole('switch', { name: /Se répète chaque semaine/i }));
    expect(await screen.findByLabelText(/Jour de la semaine/i)).toBeInTheDocument();
  });

  it('récurrent sans heure de fin → message d\'erreur explicite, aucun appel API (la durée d\'une occurrence vient de Début→Fin)', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Nouvelle animation/ }));
    fillMinimalRequiredFields('Mêlée du jeudi');
    fireEvent.click(await screen.findByRole('switch', { name: /Se répète chaque semaine/i }));
    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));
    expect(await screen.findByText(/heure de fin est requise/i)).toBeInTheDocument();
    expect(adminCreateEventSeries).not.toHaveBeenCalled();
    expect(adminCreateEvent).not.toHaveBeenCalled();
  });

  it('affiche la puce « Série » et le bouton « Série… » sur un event avec seriesId', async () => {
    adminGetEvents.mockResolvedValue([{
      id: 'ev1', name: 'Mêlée du jeudi', kind: 'MELEE', status: 'PUBLISHED',
      startTime: new Date(Date.now() + 86400_000).toISOString(), endTime: null,
      registrationDeadline: new Date(Date.now() + 3600_000).toISOString(),
      capacity: null, price: null, memberOnly: true, confirmedCount: 0, waitlistCount: 0,
      seriesId: 'series-1',
    }]);
    renderPage();
    // La puce « Série » reste sur la carte ; « Série… » a quitté la carte pour le menu ⋮.
    expect(await screen.findByText('Série')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Actions — Mêlée du jeudi' }));
    expect(await screen.findByRole('button', { name: 'Série…' })).toBeInTheDocument();
  });

  it('« Prolonger » depuis le dialog appelle adminExtendEventSeries avec la nouvelle date', async () => {
    adminGetEvents.mockResolvedValue([{
      id: 'ev1', name: 'Mêlée du jeudi', kind: 'MELEE', status: 'PUBLISHED',
      startTime: new Date(Date.now() + 86400_000).toISOString(), endTime: null,
      registrationDeadline: new Date(Date.now() + 3600_000).toISOString(),
      capacity: null, price: null, memberOnly: true, confirmedCount: 0, waitlistCount: 0,
      seriesId: 'series-1',
    }]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions — Mêlée du jeudi' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Série…' }));
    expect(await screen.findByText(/Gérer la série/i)).toBeInTheDocument();
    // Le champ « Nouvelle date de fin » n'est qu'un DateField (pas d'heure) : un clic sur le
    // déclencheur puis « Aujourd'hui » suffit à lui donner une valeur valide.
    fireEvent.click(screen.getByRole('button', { name: /Nouvelle date de fin/i }));
    fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Prolonger$/i }));
    await waitFor(() => expect(adminExtendEventSeries).toHaveBeenCalledWith('c1', 'series-1', expect.any(String), 'tok'));
  });

  it('« Annuler la série » puis confirmer appelle adminCancelEventSeries', async () => {
    adminGetEvents.mockResolvedValue([{
      id: 'ev1', name: 'Mêlée du jeudi', kind: 'MELEE', status: 'PUBLISHED',
      startTime: new Date(Date.now() + 86400_000).toISOString(), endTime: null,
      registrationDeadline: new Date(Date.now() + 3600_000).toISOString(),
      capacity: null, price: null, memberOnly: true, confirmedCount: 0, waitlistCount: 0,
      seriesId: 'series-1',
    }]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions — Mêlée du jeudi' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Série…' }));
    fireEvent.click(await screen.findByRole('button', { name: /Annuler la série/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Confirmer$/i }));
    await waitFor(() => expect(adminCancelEventSeries).toHaveBeenCalledWith('c1', 'series-1', 'tok'));
  });
});

describe('Dupliquer un event', () => {
  const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

  it('ouvre la création pré-remplie, nom « (copie) », sans récurrence, dates futures', async () => {
    adminGetEvents.mockResolvedValue([
      {
        id: 'e1', name: 'Mêlée Test', kind: 'MELEE', description: '', status: 'PUBLISHED',
        startTime: iso(-20), endTime: null, registrationDeadline: iso(-22),
        capacity: 12, price: '8', memberOnly: true, clubSportId: null,
        requirePrepayment: false, confirmedCount: 0, waitlistCount: 0,
      },
    ]);
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Actions — Mêlée Test' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Dupliquer' }));

    // mode création (pas édition)
    expect(screen.queryByText("Modifier l'animation")).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Créer/ })).toBeInTheDocument();
    // nom copié + suffixe
    expect(screen.getByDisplayValue('Mêlée Test (copie)')).toBeInTheDocument();
    // la récurrence n'est pas héritée
    expect(screen.getByRole('switch', { name: /Se répète chaque semaine/ })).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));
    await waitFor(() => expect(adminCreateEvent).toHaveBeenCalled());
    expect(adminUpdateEvent).not.toHaveBeenCalled();
    expect(adminCreateEventSeries).not.toHaveBeenCalled();
    const [, body] = adminCreateEvent.mock.calls[0];
    expect(body.name).toBe('Mêlée Test (copie)');
    expect(body.capacity).toBe(12);
    expect(body.memberOnly).toBe(true);
    expect(new Date(body.startTime).getTime()).toBeGreaterThan(Date.now());
  });
});

// La bannière affichait le code serveur brut : l'admin lisait littéralement
// « ORGANIZER_INVALID ». Dictionnaire ERROR_FR, calqué sur /admin/tournaments.
describe('bannière d’erreur', () => {
  const fillAndCreate = async () => {
    fireEvent.click(await screen.findByRole('button', { name: /Nouvelle animation/ }));
    fillMinimalRequiredFields();
    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));
  };

  it('traduit ORGANIZER_INVALID en français', async () => {
    adminCreateEvent.mockRejectedValue(new Error('ORGANIZER_INVALID'));
    renderPage();
    await fillAndCreate();
    expect(await screen.findByText(/n’est plus organisateur/)).toBeInTheDocument();
    expect(screen.queryByText('ORGANIZER_INVALID')).not.toBeInTheDocument();
  });

  // Le bouton « Supprimer » n'apparaît que sur un event à 0 inscrit — HAS_REGISTRATIONS
  // remonte donc d'une liste périmée (quelqu'un s'est inscrit entre le chargement et le clic).
  it('traduit HAS_REGISTRATIONS (inscription arrivée depuis le chargement de la liste)', async () => {
    adminGetEvents.mockResolvedValue([{
      id: 'ev1', name: 'Mêlée', kind: 'MELEE', description: '', status: 'DRAFT',
      startTime: new Date(Date.now() + 86_400_000).toISOString(), endTime: null,
      registrationDeadline: new Date(Date.now() + 3_600_000).toISOString(),
      capacity: null, price: null, memberOnly: false, clubSportId: null,
      requirePrepayment: false, confirmedCount: 0, waitlistCount: 0,
    }]);
    adminDeleteEvent.mockRejectedValue(new Error('HAS_REGISTRATIONS'));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions — Mêlée' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Supprimer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Supprimer' }));
    expect(await screen.findByText(/annulez-le plutôt que de le supprimer/)).toBeInTheDocument();
  });

  // Repli : un code non répertorié doit rester lisible tel quel (utile au support), jamais
  // être écrasé par un « une erreur est survenue » qui perdrait l'information.
  it('affiche tel quel un code inconnu du dictionnaire', async () => {
    adminCreateEvent.mockRejectedValue(new Error('SOMETHING_UNMAPPED'));
    renderPage();
    await fillAndCreate();
    expect(await screen.findByText('SOMETHING_UNMAPPED')).toBeInTheDocument();
  });
});

// Task 12 : désignation d'un organisateur depuis /admin/events — miroir du J/A des tournois.
describe('Organisateur', () => {
  const LEA = { userId: 'u1', firstName: 'Léa', lastName: 'Girard', avatarUrl: null };
  const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
  const baseEvent = {
    kind: 'MELEE', description: '', status: 'DRAFT', endTime: null,
    capacity: null, price: null, memberOnly: false, clubSportId: null,
    requirePrepayment: false, confirmedCount: 0, waitlistCount: 0,
  };
  const organizerSelect = () => screen.getByLabelText('Organisateur') as HTMLSelectElement;
  // Le vivier arrive de façon asynchrone : sans cette attente, tout organizerUserId serait
  // « hors vivier » par simple retard de chargement et les tests seraient creux.
  const awaitVivier = async () => {
    fireEvent.click(await screen.findByRole('button', { name: /Nouvelle animation/ }));
    await within(await screen.findByLabelText('Organisateur')).findByRole('option', { name: 'Léa Girard' });
  };

  it('propose le vivier des organisateurs et renvoie null pour « Aucun »', async () => {
    adminGetOrganizers.mockResolvedValue([LEA]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Nouvelle animation/ }));
    const select = await screen.findByLabelText('Organisateur');
    expect(await within(select).findByRole('option', { name: 'Léa Girard' })).toBeInTheDocument();

    fireEvent.change(select, { target: { value: 'u1' } });
    expect((select as HTMLSelectElement).value).toBe('u1');

    // « Aucun » doit EFFACER la désignation : null explicite, jamais undefined.
    fireEvent.change(select, { target: { value: '' } });
    expect((select as HTMLSelectElement).value).toBe('');
    fillMinimalRequiredFields();
    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));
    await waitFor(() => expect(adminCreateEvent).toHaveBeenCalled());
    expect(adminCreateEvent.mock.calls[0][1].organizerUserId).toBeNull();
  });

  it('en édition, un organisateur hors vivier reste désigné via une option de repli', async () => {
    adminGetOrganizers.mockResolvedValue([LEA]);
    adminGetEvents.mockResolvedValue([
      // Brouillons triés par début croissant → [0] = orphelin, [1] = valide.
      { ...baseEvent, id: 'ev-orphan', name: 'Mêlée orpheline', startTime: iso(1), registrationDeadline: iso(0.5), organizerUserId: 'ghost' },
      { ...baseEvent, id: 'ev-ok', name: 'Mêlée organisée', startTime: iso(2), registrationDeadline: iso(1.5), organizerUserId: 'u1' },
    ]);
    renderPage();
    await awaitVivier();
    const modifier = () => screen.getAllByRole('button', { name: /^Modifier$/ });

    // Facette décochée depuis la désignation → l'organisateur reste désigné et VISIBLEMENT
    // sélectionné via une option de repli. ⚠️ `.value` seul ne suffirait pas à prouver que
    // l'option existe (un <select> dont la value ne matche aucune <option> lit '' en retour) :
    // on asserte donc l'option réellement sélectionnée.
    fireEvent.click(modifier()[0]);
    expect(organizerSelect().value).toBe('ghost');
    expect(organizerSelect().selectedOptions[0]).toHaveTextContent('Organisateur actuel (hors liste)');

    // Cœur : enregistrer sans rien toucher ne doit PAS effacer la désignation.
    fireEvent.click(screen.getByRole('button', { name: /^Enregistrer$/ }));
    await waitFor(() => expect(adminUpdateEvent).toHaveBeenCalled());
    expect(adminUpdateEvent.mock.calls[0][2].organizerUserId).toBe('ghost');

    // Contrôle positif : un organisateur toujours dans le vivier est pré-rempli sous son nom,
    // sans option de repli.
    fireEvent.click(modifier()[1]);
    expect(organizerSelect().value).toBe('u1');
    expect(organizerSelect().selectedOptions[0]).toHaveTextContent('Léa Girard');
    expect(within(organizerSelect()).queryByRole('option', { name: /hors liste/i })).not.toBeInTheDocument();
  });

  it('vivier encore en vol : la désignation survit à un enregistrement sans modification', async () => {
    // Le vivier ne répond jamais → `organizers` reste vide pendant toute l'édition. Aucune
    // neutralisation ne doit s'appuyer dessus, sinon un simple « Enregistrer » effacerait un
    // organisateur parfaitement légitime.
    adminGetOrganizers.mockReturnValue(new Promise<never>(() => {}));
    adminGetEvents.mockResolvedValue([
      { ...baseEvent, id: 'ev1', name: 'Mêlée', startTime: iso(1), registrationDeadline: iso(0.5), organizerUserId: 'u1' },
    ]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /^Modifier$/ }));
    expect(organizerSelect().value).toBe('u1');
    fireEvent.click(screen.getByRole('button', { name: /^Enregistrer$/ }));
    await waitFor(() => expect(adminUpdateEvent).toHaveBeenCalled());
    expect(adminUpdateEvent.mock.calls[0][2].organizerUserId).toBe('u1');
  });

  it('transmet l’organisateur à la création d’une série récurrente', async () => {
    adminGetOrganizers.mockResolvedValue([LEA]);
    adminGetEvents.mockResolvedValue([
      {
        ...baseEvent, id: 'ev1', name: 'Mêlée du jeudi',
        startTime: iso(-20), endTime: new Date(Date.now() - 20 * 86_400_000 + 2 * 3_600_000).toISOString(),
        registrationDeadline: iso(-21), organizerUserId: 'u1',
      },
    ]);
    renderPage();
    await awaitVivier();
    // La duplication hérite de l'organisateur (encore dans le vivier)…
    fireEvent.click(screen.getByRole('button', { name: 'Actions — Mêlée du jeudi' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Dupliquer' }));
    expect(organizerSelect().value).toBe('u1');

    // …et le chemin « série » le transmet aussi (il liste les champs un par un).
    fireEvent.click(screen.getByRole('switch', { name: /Se répète chaque semaine/ }));
    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));
    await waitFor(() => expect(adminCreateEventSeries).toHaveBeenCalled());
    expect(adminCreateEventSeries.mock.calls[0][1].organizerUserId).toBe('u1');
  });

  // Dupliquer CRÉE un event, et createEvent valide TOUJOURS la désignation (contrairement à
  // updateEvent, qui ne valide que sur changement pour ne pas figer un event dont
  // l'organisateur a été déchu). Recopier un organisateur hors vivier condamnerait donc le
  // duplicata à ORGANIZER_INVALID. Même geste que /admin/tournaments pour le J/A.
  it('la duplication repart sur « Aucun » quand l’organisateur n’est plus dans le vivier', async () => {
    adminGetOrganizers.mockResolvedValue([LEA]);
    adminGetEvents.mockResolvedValue([
      { ...baseEvent, id: 'ev1', name: 'Mêlée', startTime: iso(-20), registrationDeadline: iso(-21), organizerUserId: 'ghost' },
    ]);
    renderPage();
    await awaitVivier();
    fireEvent.click(screen.getByRole('button', { name: 'Actions — Mêlée' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Dupliquer' }));
    expect(organizerSelect().value).toBe('');
    expect(within(organizerSelect()).queryByRole('option', { name: /hors liste/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));
    await waitFor(() => expect(adminCreateEvent).toHaveBeenCalled());
    expect(adminCreateEvent.mock.calls[0][1].organizerUserId).toBeNull();
  });
});

describe('AdminEvents — périodes d\'exclusion à la création', () => {
  it('alerte le nombre d\'occurrences exclues quand excluded > 0', async () => {
    adminCreateEventSeries.mockResolvedValue({ seriesId: 'series-1', created: 3, excluded: 1 });
    const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Nouvelle animation' }));
    fireEvent.change(screen.getByPlaceholderText('Mêlée du vendredi'), { target: { value: 'Mêlée du jeudi' } });
    fireEvent.click(screen.getByRole('switch', { name: /Se répète chaque semaine/i }));

    // Début / Fin / Limite d'inscription (DateTimeField) : chaque déclencheur nomme
    // désormais son objet (Date de début / Heure de début, etc.) — plus besoin de les
    // distinguer par ordre d'apparition dans le DOM.
    fireEvent.click(screen.getByRole('button', { name: 'Date de début' }));
    fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
    // Fin : une heure différente du Début (18h05 au lieu de 18h00) donne une durée > 0.
    const endTimeInput = screen.getByRole('textbox', { name: 'Heure de fin' });
    fireEvent.change(endTimeInput, { target: { value: '1805' } });
    fireEvent.blur(endTimeInput);

    fireEvent.click(screen.getByRole('button', { name: /Début de la période exclue/i }));
    fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
    fireEvent.click(screen.getByRole('button', { name: /Exclure cette période/i }));
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer|Créer/i }));
    await waitFor(() => expect(adminCreateEventSeries).toHaveBeenCalledWith('c1', expect.objectContaining({
      excludedPeriods: [{ start: expect.any(String), end: expect.any(String) }],
    }), 'tok'));
    expect(alertSpy).toHaveBeenCalledWith(expect.stringContaining('exclue'));
    alertSpy.mockRestore();
  });
});

describe('AdminEvents — SeriesManageDialog charge et met à jour les exclusions', () => {
  const seriesEvent = () => ({
    id: 'ev1', name: 'Mêlée du jeudi', kind: 'MELEE', status: 'PUBLISHED',
    startTime: new Date(Date.now() + 86400_000).toISOString(), endTime: null,
    registrationDeadline: new Date(Date.now() + 3600_000).toISOString(),
    capacity: null, price: null, memberOnly: true, confirmedCount: 0, waitlistCount: 0,
    seriesId: 'series-1',
  });

  it('affiche les périodes déjà exclues après ouverture du dialog', async () => {
    adminGetEvents.mockResolvedValue([seriesEvent()]);
    adminGetEventSeries.mockResolvedValue({ excludedDates: [{ start: '2026-12-20', end: '2027-01-05' }] });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions — Mêlée du jeudi' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Série…' }));
    expect(await screen.findByText('20/12/2026 → 05/01/2027')).toBeInTheDocument();
  });

  it('« Exclure » appelle adminExcludeEventSeriesPeriod et affiche le compte annulé', async () => {
    adminGetEvents.mockResolvedValue([seriesEvent()]);
    adminGetEventSeries.mockResolvedValue({ excludedDates: [] });
    adminExcludeEventSeriesPeriod.mockResolvedValue({ cancelled: 1 });
    const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions — Mêlée du jeudi' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Série…' }));
    await screen.findByText('Aucune');
    fireEvent.click(screen.getByRole('button', { name: /Début de la période à exclure/i }));
    fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Exclure$/i }));
    await waitFor(() => expect(adminExcludeEventSeriesPeriod).toHaveBeenCalledWith(
      'c1', 'series-1', { start: expect.any(String), end: expect.any(String) }, 'tok',
    ));
    expect(alertSpy).toHaveBeenCalledWith(expect.stringContaining('annulée'));
    // Régression : l'exclusion doit recharger la liste (les cartes d'events derrière le dialog
    // ne doivent pas rester figées sur un statut périmé) et re-vérifier les exclusions côté serveur.
    await waitFor(() => expect(adminGetEvents).toHaveBeenCalledTimes(2));
    expect(adminGetEventSeries).toHaveBeenCalledTimes(2);
    alertSpy.mockRestore();
  });

  it('si adminGetEventSeries echoue, "Prolonger" reste desactive (pas de reapplication silencieuse)', async () => {
    adminGetEvents.mockResolvedValue([seriesEvent()]);
    adminGetEventSeries.mockRejectedValue(new Error('boom'));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions — Mêlée du jeudi' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Série…' }));
    await screen.findByText(/Impossible de vérifier les périodes déjà exclues/i);
    fireEvent.click(screen.getByRole('button', { name: /Nouvelle date de fin/i }));
    fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
    expect(screen.getByRole('button', { name: /^Prolonger$/i })).toBeDisabled();
  });
});

describe('AdminEvents — Début/Fin/Limite nommés distinctement', () => {
  it('les 6 déclencheurs (3 dates + 3 heures) ont chacun un nom accessible propre', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Nouvelle animation' }));
    expect(screen.getByRole('button', { name: 'Date de début' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Heure de début' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Date de fin' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Heure de fin' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Date de la limite d'inscription" })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: "Heure de la limite d'inscription" })).toBeInTheDocument();
  });
});

// Task 10 : le formulaire de création/édition quitte le haut de page pour un DialogShell,
// même geste que /admin/tournaments (commit 95a52eb1).
describe('formulaire en dialogue', () => {
  it('« Nouvelle animation » ouvre un dialogue', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Nouvelle animation/ }));
    expect(await screen.findByRole('dialog', { name: 'Nouvelle animation' })).toBeInTheDocument();
  });

  it('basculer le chat de groupe ne déclenche pas la garde de saisie', async () => {
    // groupChatEnabled est ecrit immediatement en base : le formulaire ne doit pas devenir « sale »
    adminGetEvents.mockResolvedValue([clubEvent()]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Modifier' }));
    fireEvent.click(await screen.findByRole('switch', { name: /Chat de groupe/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Fermer' }));
    expect(screen.queryByText(/Abandonner les modifications/)).not.toBeInTheDocument();
  });
});

// Actions hiérarchisées (8 boutons gris -> action primaire + Modifier + menu ⋮), même geste
// que /admin/tournaments (commit 8019fbc1).
describe('actions hiérarchisées', () => {
  it('la carte n’expose que Inscrits, Modifier et le ⋮ (rangée exacte)', async () => {
    adminGetEvents.mockResolvedValue([clubEvent()]);
    renderPage();
    await screen.findByText('Mêlée du jeudi');

    // Remettre un bouton (ex. « Annuler ») directement sur la carte doit faire rougir ce test :
    // on asserte donc le contenu exact de la rangée d'actions (comptage + noms accessibles),
    // pas seulement l'absence de deux boutons précis.
    const kebab = screen.getByRole('button', { name: 'Actions — Mêlée du jeudi' });
    const row = kebab.parentElement as HTMLElement;
    const rowButtons = within(row).getAllByRole('button');
    expect(rowButtons).toHaveLength(3);
    expect(rowButtons.map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual([
      'Inscrits', 'Modifier', 'Actions — Mêlée du jeudi',
    ]);
  });

  it('« Repasser en brouillon » vit dans le ⋮ et appelle l’API', async () => {
    adminGetEvents.mockResolvedValue([clubEvent()]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions — Mêlée du jeudi' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Repasser en brouillon' }));
    await waitFor(() => expect(adminUpdateEvent).toHaveBeenCalledWith('c1', 'ev1', { status: 'DRAFT' }, 'tok'));
  });

  it('« Annuler » vit dans le ⋮ et appelle l’API', async () => {
    adminGetEvents.mockResolvedValue([clubEvent()]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions — Mêlée du jeudi' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Annuler' }));
    await waitFor(() => expect(adminUpdateEvent).toHaveBeenCalledWith('c1', 'ev1', { status: 'CANCELLED' }, 'tok'));
  });

  it('« Supprimer » reste absent du ⋮ dès qu’il y a un inscrit', async () => {
    adminGetEvents.mockResolvedValue([clubEvent({ confirmedCount: 3 })]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions — Mêlée du jeudi' }));
    expect(screen.queryByRole('button', { name: 'Supprimer' })).not.toBeInTheDocument();
  });

  // La condition `menuGroup !== 'past'` sur Supprimer était un durcissement récent, jamais
  // demandé : avant la hiérarchisation, un event PASSÉ à 0 inscrit et 0 liste d'attente pouvait
  // déjà être supprimé. La règle d'origine (confirmedCount === 0 && waitlistCount === 0) suffit.
  it('un event passé à 0 inscrit reste supprimable depuis le ⋮', async () => {
    adminGetEvents.mockResolvedValue([clubEvent({
      startTime: new Date(Date.now() - 5 * 86_400_000).toISOString(),
      registrationDeadline: new Date(Date.now() - 6 * 86_400_000).toISOString(),
      confirmedCount: 0, waitlistCount: 0,
    })]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions — Mêlée du jeudi' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Supprimer' }));
    expect(adminDeleteEvent).not.toHaveBeenCalled();
    // Le libellé de confirmation (ConfirmDialog.confirmLabel) est aussi « Supprimer ».
    fireEvent.click(screen.getByRole('button', { name: 'Supprimer' }));
    await waitFor(() => expect(adminDeleteEvent).toHaveBeenCalledWith('c1', 'ev1', 'tok'));
  });

  it('un event annulé peut être republié depuis le ⋮', async () => {
    adminGetEvents.mockResolvedValue([clubEvent({ status: 'CANCELLED' })]);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions — Mêlée du jeudi' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Republier' }));
    await waitFor(() => expect(adminUpdateEvent).toHaveBeenCalledWith('c1', 'ev1', { status: 'PUBLISHED' }, 'tok'));
  });
});

describe('Accès conservés sur brouillon/annulé (menu ⋮)', () => {
  // Avant la hiérarchisation, « Inscrits » était offert sans condition sur toutes les cartes.
  // La refonte l'a masqué sur draft/cancelled — un event annulé n'avait alors plus aucune
  // surface pour voir ses inscrits, au moment précis où l'admin en a le plus besoin (prévenir,
  // rembourser). L'accès reste donc offert via le menu ⋮.
  it('un event annulé garde l’accès à Inscrits via le menu ⋮', async () => {
    adminGetEvents.mockResolvedValue([clubEvent({ status: 'CANCELLED' })]);
    renderPage();

    expect(await screen.findByText('Mêlée du jeudi')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Inscrits' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Actions — Mêlée du jeudi' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Inscrits' }));
    await waitFor(() => expect(adminGetEvent).toHaveBeenCalledWith('c1', 'ev1', 'tok'));
  });

  it('un event brouillon garde l’accès à Inscrits via le menu ⋮', async () => {
    adminGetEvents.mockResolvedValue([clubEvent({ status: 'DRAFT' })]);
    renderPage();

    expect(await screen.findByText('Mêlée du jeudi')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Inscrits' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Actions — Mêlée du jeudi' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Inscrits' }));
    await waitFor(() => expect(adminGetEvent).toHaveBeenCalledWith('c1', 'ev1', 'tok'));
  });
});

// ⚠️ Même piège que sur les tournois : « Aucun event. » sur une panne réseau est un mensonge.
it('un chargement en échec annonce l’échec, pas « Aucun event. »', async () => {
  adminGetEvents.mockRejectedValue(new Error('boom'));
  renderPage();
  expect(await screen.findByText(/n’ont pas pu être chargés|n'ont pas pu être chargés/i)).toBeInTheDocument();
  expect(screen.queryByText('Aucun event.')).not.toBeInTheDocument();
});

/**
 * Ouvre « Nouvelle animation » et renseigne les deux dates — sans elles, pas de section Terrains.
 * `DateField` est un calendrier maison (déclencheur `role="button"`) : « Aujourd'hui » pour les
 * deux suffit à donner un jour non vide à `localDays`.
 */
async function openEventFormWithDates() {
  fireEvent.click(await screen.findByRole('button', { name: /Nouvelle animation/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Date de début' }));
  fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
  fireEvent.click(screen.getByRole('button', { name: 'Date de fin' }));
  fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
  fireEvent.click(screen.getByRole('button', { name: "Date de la limite d'inscription" }));
  fireEvent.click(screen.getByRole('button', { name: /Aujourd'hui/i }));
}

describe('AdminEvents — terrains bloqués', () => {
  it('offre tous les terrains ACTIFS quand l animation n a pas de sport', async () => {
    renderPage();
    await openEventFormWithDates();
    expect(await screen.findByRole('button', { name: 'Court 1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tennis 1' })).toBeInTheDocument(); // pas de sport ⇒ tout
    expect(screen.queryByRole('button', { name: 'Court 3' })).not.toBeInTheDocument(); // inactif
  });

  it('enregistrer cree l animation PUIS pose les blocages sur son id', async () => {
    adminCreateEvent.mockResolvedValue({ id: 'ev-new' });
    renderPage();
    await openEventFormWithDates();
    fireEvent.change(screen.getByPlaceholderText(/Mêlée du vendredi/), { target: { value: 'Mêlée' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Court 1' }));
    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));

    await waitFor(() => expect(adminSetCourtBlocks).toHaveBeenCalledWith(
      'c1', 'events', 'ev-new', { resourceIds: ['c1'], fromHm: '09:00', toHm: '18:00' }, 'tok',
    ));
  });

  it('un echec des terrains recharge QUAND MEME la liste', async () => {
    adminCreateEvent.mockResolvedValue({ id: 'ev-new' });
    adminSetCourtBlocks.mockRejectedValue(new Error('END_TIME_REQUIRED'));
    renderPage();
    await waitFor(() => expect(adminGetEvents).toHaveBeenCalledTimes(1));
    await openEventFormWithDates();
    fireEvent.change(screen.getByPlaceholderText(/Mêlée du vendredi/), { target: { value: 'Mêlée' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Court 1' }));
    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));

    expect(await screen.findByText(/heure de fin/i)).toBeInTheDocument();
    await waitFor(() => expect(adminGetEvents.mock.calls.length).toBeGreaterThan(1));
  });

});

/**
 * Ouvre « Nouvelle animation », renseigne les dates ponctuelles (nécessaires pour que le formulaire
 * les porte), puis coche « Se répète chaque semaine ».
 */
async function openRecurring() {
  await openEventFormWithDates();
  fireEvent.click(screen.getByRole('switch', { name: /Se répète chaque semaine/ }));
}

describe('AdminEvents — terrains bloqués d une animation recurrente (lot 2)', () => {
  it('la branche recurrente affiche les puces, pas le message « depuis le planning »', async () => {
    renderPage();
    await openRecurring();
    expect(await screen.findByRole('button', { name: 'Court 1' })).toBeInTheDocument();
    expect(screen.queryByText(/se bloquent depuis le planning/)).not.toBeInTheDocument();
  });

  it('sans date de fin choisie, le recap le dit', async () => {
    renderPage();
    await openRecurring();
    // Le recap dit d'abord « Aucun terrain bloqué » tant que rien n'est coché — cocher un
    // terrain fait apparaître le VRAI obstacle : pas de date de fin.
    fireEvent.click(await screen.findByRole('button', { name: 'Court 1' }));
    expect(await screen.findByText('Choisissez une date de fin.')).toBeInTheDocument();
  });

  it('creer une serie recurrente avec des terrains coches pose les blocages sur son id', async () => {
    adminCreateEventSeries.mockResolvedValue({ seriesId: 'evser-new', created: 4, excluded: 0 });
    renderPage();
    await openRecurring();
    fireEvent.change(screen.getByPlaceholderText(/Mêlée du vendredi/), { target: { value: 'Mêlée du jeudi' } });
    // Début/Fin sont sur le même jour au même horaire par défaut (18h) : durationMin serait nul.
    // On avance l'heure de fin — c'est un champ TEXTE (contrairement à la date), fireEvent.change
    // fonctionne directement dessus.
    const endTimeInput = screen.getByRole('textbox', { name: 'Heure de fin' });
    fireEvent.change(endTimeInput, { target: { value: '2000' } });
    fireEvent.blur(endTimeInput);
    fireEvent.click(await screen.findByRole('button', { name: 'Court 1' }));
    // N'importe quel jour du mois affiché suffit — le test ne porte pas sur LA date choisie.
    fireEvent.click(screen.getByRole('button', { name: 'Date de fin de la série' }));
    const dayCells = await screen.findAllByRole('button', { name: /^\d{2}\/\d{2}\/\d{4}$/ });
    fireEvent.click(dayCells[0]);
    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));

    await waitFor(() => expect(adminSetSeriesCourtBlocks).toHaveBeenCalledWith(
      'c1', 'evser-new', { resourceIds: ['c1'], fromHm: '09:00', toHm: '18:00' }, 'tok',
    ));
  });

  it('sans terrain coche, ne pose aucune serie de blocage', async () => {
    adminCreateEventSeries.mockResolvedValue({ seriesId: 'evser-new', created: 4, excluded: 0 });
    renderPage();
    await openRecurring();
    fireEvent.change(screen.getByPlaceholderText(/Mêlée du vendredi/), { target: { value: 'Mêlée du jeudi' } });
    const endTimeInput = screen.getByRole('textbox', { name: 'Heure de fin' });
    fireEvent.change(endTimeInput, { target: { value: '2000' } });
    fireEvent.blur(endTimeInput);
    fireEvent.click(screen.getByRole('button', { name: 'Date de fin de la série' }));
    const dayCells = await screen.findAllByRole('button', { name: /^\d{2}\/\d{2}\/\d{4}$/ });
    fireEvent.click(dayCells[0]);
    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));

    await waitFor(() => expect(adminCreateEventSeries).toHaveBeenCalled());
    expect(adminSetSeriesCourtBlocks).not.toHaveBeenCalled();
  });
});
