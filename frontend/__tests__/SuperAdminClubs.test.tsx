import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import SuperAdminClubs from '../app/superadmin/clubs/page';
import { ThemeProvider } from '../lib/theme/ThemeProvider';

const platformClubs = jest.fn();
const platformSetClubStatus = jest.fn();
jest.mock('../lib/api', () => ({
  api: {
    platformClubs: (...a: unknown[]) => platformClubs(...a),
    platformSetClubStatus: (...a: unknown[]) => platformSetClubStatus(...a),
    platformSetBillingExempt: jest.fn(),
    platformChangeClubSlug: jest.fn(),
  },
}));
jest.mock('../lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 'tok' }) }));

const mkClub = (over: Record<string, unknown>) => ({
  id: 'club-1', slug: 'arena', name: 'Arena Paris', city: 'Paris',
  status: 'ACTIVE', createdAt: '2026-01-01', aliases: [],
  owners: [{ id: 'u1', email: 'owner@arena.fr', firstName: 'O', lastName: 'M' }],
  counts: { adherents: 10, resources: 4 },
  billing: { activeMembers: 10, observedTier: 0, state: 'FREE', exempt: false, subscribedTier: null, subscription: null },
  ...over,
});

function renderPage() {
  return render(<ThemeProvider><SuperAdminClubs /></ThemeProvider>);
}

beforeEach(() => {
  jest.clearAllMocks();
  platformClubs.mockResolvedValue([
    mkClub({ id: 'club-1', name: 'Arena Paris', slug: 'arena', city: 'Paris' }),
    mkClub({ id: 'club-2', name: 'Lyon Padel', slug: 'lyon', city: 'Lyon' }),
  ]);
});

it('le nom du club est un lien vers la fiche', async () => {
  renderPage();
  const link = await screen.findByRole('link', { name: 'Arena Paris' });
  expect(link).toHaveAttribute('href', '/superadmin/clubs/club-1');
});

it('la recherche filtre par nom/ville', async () => {
  renderPage();
  await screen.findByText('Arena Paris');
  expect(screen.getByText('Lyon Padel')).toBeInTheDocument();
  fireEvent.change(screen.getByPlaceholderText(/Rechercher un club/i), { target: { value: 'lyon' } });
  await waitFor(() => expect(screen.queryByText('Arena Paris')).not.toBeInTheDocument());
  expect(screen.getByText('Lyon Padel')).toBeInTheDocument();
});

it('limite la table à 20 clubs et révèle le reste via « Charger plus »', async () => {
  platformClubs.mockResolvedValue(
    Array.from({ length: 24 }, (_, i) => mkClub({ id: `club-${i}`, name: `Club ${i}`, slug: `club-${i}`, city: 'Paris' })),
  );
  renderPage();
  await screen.findByText('Club 0');
  expect(screen.getByText('Club 19')).toBeInTheDocument();
  expect(screen.queryByText('Club 20')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Charger plus' }));
  expect(await screen.findByText('Club 23')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Charger plus' })).not.toBeInTheDocument();
});

it('affiche la date de création du club', async () => {
  // Date à midi UTC : une date à minuit basculerait d'un jour selon le fuseau de la machine.
  platformClubs.mockResolvedValue([mkClub({ createdAt: '2026-01-15T12:00:00Z' })]);
  renderPage();
  expect(await screen.findByText('15 janvier 2026')).toBeInTheDocument();
});

it('trie par adhérents au clic sur la colonne, et inverse au second clic', async () => {
  platformClubs.mockResolvedValue([
    mkClub({ id: 'a', name: 'Petit', slug: 'petit', counts: { adherents: 5, resources: 1 } }),
    mkClub({ id: 'b', name: 'Gros', slug: 'gros', counts: { adherents: 900, resources: 9 } }),
  ]);
  renderPage();
  await screen.findByText('Petit');
  const header = screen.getByRole('button', { name: 'Adhérents' });

  // Premier clic : le plus gros d'abord — c'est la question qu'on se pose en triant.
  fireEvent.click(header);
  expect(screen.getAllByRole('link').map((l) => l.textContent)).toEqual(['Gros', 'Petit']);
  expect(screen.getByRole('columnheader', { name: 'Adhérents' })).toHaveAttribute('aria-sort', 'descending');

  fireEvent.click(header);
  expect(screen.getAllByRole('link').map((l) => l.textContent)).toEqual(['Petit', 'Gros']);
  expect(screen.getByRole('columnheader', { name: 'Adhérents' })).toHaveAttribute('aria-sort', 'ascending');
});

it('annonce explicitement une recherche sans résultat', async () => {
  renderPage();
  await screen.findByText('Arena Paris');
  fireEvent.change(screen.getByPlaceholderText(/Rechercher un club/i), { target: { value: 'zzz' } });
  expect(await screen.findByText(/Aucun club ne correspond/)).toBeInTheDocument();
});

it('un échec de « Suspendre » affiche l\'erreur DANS la modale ouverte (pas derrière le voile)', async () => {
  platformClubs.mockResolvedValue([mkClub({ id: 'club-1', name: 'Arena Paris', slug: 'arena', city: 'Paris' })]);
  platformSetClubStatus.mockRejectedValue(new Error('boom'));
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: 'Suspendre' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Suspendre' }));
  await waitFor(() => expect(platformSetClubStatus).toHaveBeenCalled());
  // La modale reste ouverte (l'échec n'a pas été traité comme un succès) ET porte l'erreur.
  expect(screen.getByRole('dialog')).toBe(dialog);
  expect(within(dialog).getByText(/Échec de la mise à jour du statut/)).toBeInTheDocument();
});

it('panne réseau au chargement → message d\'erreur distinct d\'une liste vide', async () => {
  platformClubs.mockRejectedValue(new Error('network'));
  renderPage();
  expect(await screen.findByText(/Impossible de charger les clubs/)).toBeInTheDocument();
  expect(screen.queryByText(/Aucun club sur la plateforme/)).not.toBeInTheDocument();
});

it('une nouvelle recherche repart de la première page', async () => {
  platformClubs.mockResolvedValue(
    Array.from({ length: 24 }, (_, i) => mkClub({ id: `club-${i}`, name: `Club ${i}`, slug: `club-${i}`, city: 'Paris' })),
  );
  renderPage();
  await screen.findByText('Club 0');
  fireEvent.click(screen.getByRole('button', { name: 'Charger plus' }));
  await screen.findByText('Club 23');
  // On tape une recherche qui ne matche presque rien, puis on l'efface : la page doit être
  // repartie de zéro, pas restée bloquée à 44 lignes visibles sur une liste de 24.
  fireEvent.change(screen.getByPlaceholderText(/Rechercher un club/i), { target: { value: 'zzz' } });
  await waitFor(() => expect(screen.queryByText('Club 0')).not.toBeInTheDocument());
  fireEvent.change(screen.getByPlaceholderText(/Rechercher un club/i), { target: { value: '' } });
  await screen.findByText('Club 0');
  expect(screen.getByText('Club 19')).toBeInTheDocument();
  expect(screen.queryByText('Club 20')).not.toBeInTheDocument();
});
