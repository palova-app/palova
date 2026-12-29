import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { EventsClient } from '@/app/events/EventsClient';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';

jest.mock('@/components/layout/ClubNav', () => ({ ClubNav: () => <nav /> }));

const clubVal = {
  club: { id: 'c1', slug: 'demo', name: 'Club Démo', timezone: 'Europe/Paris', clubSports: [] as unknown[] },
  loading: false,
};
jest.mock('@/lib/club/ClubProvider', () => ({ useClub: () => clubVal }));
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));

jest.mock('@/lib/api', () => ({
  ...jest.requireActual('@/lib/api'),
  api: {
    getClubTournaments: jest.fn().mockResolvedValue([]),
    getClubEvents: jest.fn().mockResolvedValue([]),
    getClubLessons: jest.fn().mockResolvedValue([]),
  },
}));

jest.mock('@/lib/events/eventsFilterPrefs', () => ({
  loadEventsFilterPref: jest.fn(() => null),
  saveEventsFilterPref: jest.fn(),
  loadEventsFiltersOpenPref: jest.fn(() => true),
  saveEventsFiltersOpenPref: jest.fn(),
}));
import {
  loadEventsFilterPref, saveEventsFilterPref, loadEventsFiltersOpenPref, saveEventsFiltersOpenPref,
} from '@/lib/events/eventsFilterPrefs';
const mockedLoad = loadEventsFilterPref as jest.Mock;
const mockedSave = saveEventsFilterPref as jest.Mock;
const mockedLoadOpen = loadEventsFiltersOpenPref as jest.Mock;
const mockedSaveOpen = saveEventsFiltersOpenPref as jest.Mock;

describe('EventsClient — mémorisation des filtres', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedLoad.mockReturnValue(null);
    mockedLoadOpen.mockReturnValue(true);
    window.history.replaceState(null, '', '/events');
  });

  it('URL vide + préférence mémorisée → restaure la source', async () => {
    mockedLoad.mockReturnValue({ source: 'competitions', categories: [], genders: [], kinds: [], memberOnly: false });
    render(<ThemeProvider><EventsClient /></ThemeProvider>);
    expect(await screen.findByRole('button', { name: /Compétitions/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /^Tout/ })).toHaveAttribute('aria-pressed', 'false');
  });

  it('un lien avec des paramètres de filtre prime sur la mémoire', async () => {
    window.history.replaceState(null, '', '/events?filtre=animations');
    mockedLoad.mockReturnValue({ source: 'competitions', categories: [], genders: [], kinds: [], memberOnly: false });
    render(<ThemeProvider><EventsClient /></ThemeProvider>);
    expect(await screen.findByRole('button', { name: /Animations/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Compétitions/ })).toHaveAttribute('aria-pressed', 'false');
  });

  it('une URL ne portant que « quand » laisse la mémoire s’appliquer aux autres champs', async () => {
    window.history.replaceState(null, '', '/events?quand=weekend');
    mockedLoad.mockReturnValue({ source: 'cours', categories: [], genders: [], kinds: [], memberOnly: false });
    render(<ThemeProvider><EventsClient /></ThemeProvider>);
    expect(await screen.findByRole('button', { name: /Cours/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Ce week-end/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('changer la source réécrit la préférence en mémoire, sans le champ « quand »', async () => {
    render(<ThemeProvider><EventsClient /></ThemeProvider>);
    await screen.findByRole('button', { name: /^Tout/ });
    mockedSave.mockClear(); // ignore l'appel lié au montage

    fireEvent.click(screen.getByRole('button', { name: /Compétitions/ }));
    await waitFor(() => expect(mockedSave).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'competitions', categories: [], genders: [], kinds: [], memberOnly: false }),
    ));
    expect(mockedSave.mock.calls[0][0]).not.toHaveProperty('when');
  });
});

describe('EventsClient — tiroir de filtres repliable', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedLoad.mockReturnValue(null);
    mockedLoadOpen.mockReturnValue(true);
    window.history.replaceState(null, '', '/events');
  });

  it('replie le tiroir au clic et mémorise l’état fermé', async () => {
    render(<ThemeProvider><EventsClient /></ThemeProvider>);
    const toggle = await screen.findByRole('button', { name: /Filtres/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(mockedSaveOpen).toHaveBeenCalledWith(false);
    expect(screen.queryByRole('button', { name: /^Tout/ })).toBeNull();
  });

  it('préférence « fermé » → tiroir replié dès le montage, sans toucher aux filtres mémorisés', async () => {
    mockedLoadOpen.mockReturnValue(false);
    mockedLoad.mockReturnValue({ source: 'competitions', categories: [], genders: [], kinds: [], memberOnly: false });
    render(<ThemeProvider><EventsClient /></ThemeProvider>);

    const toggle = await screen.findByRole('button', { name: /Filtres/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: /^Compétitions/ })).toBeNull();
    // Le badge dit qu'un filtre reste posé (la source), invisible tiroir fermé.
    expect(toggle.querySelector('span[aria-hidden]')).toHaveTextContent('1');
  });

  it('« Effacer » depuis le bouton remet la source à Tout', async () => {
    mockedLoad.mockReturnValue({ source: 'cours', categories: [], genders: [], kinds: [], memberOnly: false });
    render(<ThemeProvider><EventsClient /></ThemeProvider>);
    await screen.findByRole('button', { name: /Filtres/ });

    fireEvent.click(screen.getByRole('button', { name: 'Effacer' }));

    await waitFor(() => expect(screen.getByRole('button', { name: /^Tout/ })).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.queryByRole('button', { name: 'Effacer' })).toBeNull();
  });
});


describe('EventsClient — erreurs de chargement', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    const { api } = jest.requireMock('@/lib/api');
    api.getClubTournaments.mockResolvedValue([]);
    api.getClubEvents.mockResolvedValue([]);
    api.getClubLessons.mockResolvedValue([]);
    mockedLoad.mockReturnValue(null);
    mockedLoadOpen.mockReturnValue(true);
    window.history.replaceState(null, '', '/events');
  });

  it.each(['getClubTournaments', 'getClubEvents', 'getClubLessons'] as const)(
    '%s : affiche une erreur et permet de réessayer', async (method) => {
      const { api } = jest.requireMock('@/lib/api');
      api[method].mockRejectedValueOnce(new Error('Service indisponible'));
      render(<ThemeProvider><EventsClient /></ThemeProvider>);

      expect(await screen.findByRole('alert')).toHaveTextContent('Impossible d’actualiser');
      expect(screen.queryByText('Rien de prévu pour le moment.')).toBeNull();
      expect(screen.queryByText('Chargement…')).toBeNull();
      expect(screen.getByRole('button', { name: /^Tout/ })).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));

      expect(await screen.findByText('Rien de prévu pour le moment.')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(api.getClubTournaments).toHaveBeenCalledTimes(2);
      expect(api.getClubEvents).toHaveBeenCalledTimes(2);
      expect(api.getClubLessons).toHaveBeenCalledTimes(2);
    },
  );

  it('attend les cours avant d’afficher un agenda vide', async () => {
    const { api } = jest.requireMock('@/lib/api');
    let resolveLessons!: (lessons: []) => void;
    api.getClubLessons.mockImplementationOnce(() => new Promise((resolve) => { resolveLessons = resolve; }));
    render(<ThemeProvider><EventsClient /></ThemeProvider>);

    await waitFor(() => expect(api.getClubLessons).toHaveBeenCalledTimes(1));
    expect(screen.getByText('Chargement…')).toBeInTheDocument();
    expect(screen.queryByText('Rien de prévu pour le moment.')).toBeNull();

    resolveLessons([]);
    expect(await screen.findByText('Rien de prévu pour le moment.')).toBeInTheDocument();
  });

  const animation = {
    id: 'animation-1', name: 'Soirée du club', status: 'PUBLISHED', kind: 'SOIREE',
    startTime: new Date(Date.now() + 2 * 86400_000).toISOString(),
    endTime: null, registrationDeadline: null, capacity: 20, confirmedCount: 3,
    price: '5.00', memberOnly: false,
  };

  it('garde les activités disponibles pendant une nouvelle tentative et après son échec', async () => {
    const { api } = jest.requireMock('@/lib/api');
    api.getClubEvents.mockResolvedValueOnce([animation]);
    api.getClubLessons.mockRejectedValueOnce(new Error('cours indisponibles'));
    render(<ThemeProvider><EventsClient /></ThemeProvider>);

    expect(await screen.findByRole('link', { name: 'Soirée du club' })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('cours');
    expect(screen.getByLabelText('Au moins 1 activités à venir')).toBeVisible();
    let rejectEvents!: (reason: Error) => void;
    api.getClubEvents.mockImplementationOnce(() => new Promise((_, reject) => { rejectEvents = reject; }));
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    await waitFor(() => expect(api.getClubEvents).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('button', { name: 'Actualisation…' })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Soirée du club' })).toBeVisible();
    rejectEvents(new Error('animations indisponibles'));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('animations'));
    expect(screen.getByRole('alert')).not.toHaveTextContent('cours.');
    expect(screen.getByRole('link', { name: 'Soirée du club' })).toBeVisible();

    // Un succès vide doit remplacer l'ancienne liste, pas la conserver à tort.
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('Rien de prévu pour le moment.')).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Soirée du club' })).toBeNull();
  });

  it('nomme toutes les catégories en panne sans annoncer une absence d’activités', async () => {
    const { api } = jest.requireMock('@/lib/api');
    for (const method of ['getClubTournaments', 'getClubEvents', 'getClubLessons']) {
      api[method].mockRejectedValueOnce(new Error('indisponible'));
    }
    render(<ThemeProvider><EventsClient /></ThemeProvider>);
    expect(await screen.findByRole('alert')).toHaveTextContent('tournois, animations, cours');
    expect(screen.queryByText('Rien de prévu pour le moment.')).toBeNull();
    expect(screen.queryByText('Aucune activité ne correspond à vos filtres.')).toBeNull();
  });

  it('ne conserve pas les activités du club précédent si le nouveau club est indisponible', async () => {
    const { api } = jest.requireMock('@/lib/api');
    api.getClubEvents.mockResolvedValueOnce([animation]);
    const { rerender } = render(<ThemeProvider><EventsClient /></ThemeProvider>);
    expect(await screen.findByRole('link', { name: 'Soirée du club' })).toBeVisible();
    const previous = clubVal.club;
    try {
      clubVal.club = { ...previous, id: 'c2', slug: 'autre-club' };
      api.getClubEvents.mockRejectedValueOnce(new Error('indisponible'));
      rerender(<ThemeProvider><EventsClient /></ThemeProvider>);
      expect(screen.queryByRole('link', { name: 'Soirée du club' })).toBeNull();
      expect(await screen.findByRole('alert')).toHaveTextContent('animations');
      expect(screen.queryByRole('link', { name: 'Soirée du club' })).toBeNull();
    } finally {
      clubVal.club = previous;
    }
  });
});
