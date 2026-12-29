import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import SuperAdminSportsPage from '../app/superadmin/sports/page';
import { ThemeProvider } from '../lib/theme/ThemeProvider';

const platformListSports = jest.fn();
const platformSetSportPublished = jest.fn();
const platformDeleteSport = jest.fn();
jest.mock('../lib/api', () => ({
  api: {
    platformListSports: (...a: unknown[]) => platformListSports(...a),
    platformSetSportPublished: (...a: unknown[]) => platformSetSportPublished(...a),
    platformCreateSport: jest.fn(),
    platformUpdateSport: jest.fn(),
    platformDeleteSport: (...a: unknown[]) => platformDeleteSport(...a),
  },
}));
jest.mock('../lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 'tok', ready: true }) }));

const sport = (over: Record<string, unknown>) => ({
  id: 's1', key: 'padel', name: 'Padel', resourceNoun: 'terrain',
  defaultSlotStepMin: 30, defaultDurationsMin: [90], icon: '🎾', surfaces: [], published: true, ...over,
});

function renderPage() {
  return render(<ThemeProvider><SuperAdminSportsPage /></ThemeProvider>);
}

beforeEach(() => { jest.clearAllMocks(); platformListSports.mockResolvedValue([]); });

// Miroir de parseDurations (backend) : entre 15 et 240, multiple de 15. Sans ce contrôle, une
// durée hors bornes tapée dans « Autre… » passait ici et retombait sur « Champs invalides. » à
// l'enregistrement, sans dire quel champ posait problème.
describe('« Autre… » durée personnalisée', () => {
  it('une durée hors bornes affiche le message et n’ajoute pas de pastille', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Ajouter un sport' }));
    fireEvent.change(screen.getByPlaceholderText('Autre…'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: '+' }));
    expect(screen.getByText('Entre 15 et 240 minutes, multiple de 15.')).toBeInTheDocument();
  });

  it('une durée valide efface le message et ajoute la pastille', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Ajouter un sport' }));
    fireEvent.change(screen.getByPlaceholderText('Autre…'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: '+' }));
    fireEvent.change(screen.getByPlaceholderText('Autre…'), { target: { value: '75' } });
    fireEvent.click(screen.getByRole('button', { name: '+' }));
    expect(screen.queryByText('Entre 15 et 240 minutes, multiple de 15.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1 h 15' })).toBeInTheDocument();
  });
});

it('affiche le badge Brouillon + bouton Publier pour un sport non publié, et publie au clic', async () => {
  platformListSports.mockResolvedValue([sport({ id: 's2', name: 'Beach', published: false })]);
  platformSetSportPublished.mockResolvedValue(sport({ id: 's2', name: 'Beach', published: true }));
  renderPage();
  expect(await screen.findByText('Brouillon')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Publier' }));
  await waitFor(() => expect(platformSetSportPublished).toHaveBeenCalledWith('s2', true, 'tok'));
});

it('affiche « Dépublier » pour un sport publié', async () => {
  platformListSports.mockResolvedValue([sport({ name: 'Padel', published: true })]);
  renderPage();
  expect(await screen.findByRole('button', { name: 'Dépublier' })).toBeInTheDocument();
  expect(screen.queryByText('Brouillon')).not.toBeInTheDocument();
});

it('SPORT_HAS_RATINGS à la suppression → message clair (pas le code technique)', async () => {
  platformListSports.mockResolvedValue([sport({ name: 'Padel' })]);
  platformDeleteSport.mockRejectedValue(new Error('SPORT_HAS_RATINGS'));
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: 'Suppr.' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Supprimer' }));
  expect(await screen.findByText(/joueurs sont classés dans « Padel »/)).toBeInTheDocument();
  expect(screen.queryByText('SPORT_HAS_RATINGS')).not.toBeInTheDocument();
});
