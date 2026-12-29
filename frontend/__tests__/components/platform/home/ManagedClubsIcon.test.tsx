import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ManagedClubsIcon } from '../../../../components/platform/home/ManagedClubsIcon';
import { ThemeProvider } from '../../../../lib/theme/ThemeProvider';

const getMyClubs = jest.fn();
const goToClubAdmin = jest.fn();
jest.mock('../../../../lib/api', () => ({ assetUrl: (u: string | null) => u, api: { getMyClubs: (...a: unknown[]) => getMyClubs(...a) } }));
jest.mock('../../../../lib/session/postAuth', () => ({ goToClubAdmin: (...a: unknown[]) => goToClubAdmin(...a) }));

const club = (id: string, name: string) => ({ clubId: id, slug: id, name, role: 'OWNER' as const });
const wrap = () => render(<ThemeProvider><ManagedClubsIcon token="tok" /></ThemeProvider>);

beforeEach(() => { jest.clearAllMocks(); });

// Le joueur pur ne doit rien voir : l'icône n'existe que pour qui gère un club.
it('aucun club géré : rien du tout', async () => {
  getMyClubs.mockResolvedValue([]);
  const { container } = wrap();
  await waitFor(() => expect(getMyClubs).toHaveBeenCalled());
  expect(container.querySelector('button')).toBeNull();
});

// Un seul club : le bouton EST le raccourci (pas de menu pour un choix unique) et son nom
// accessible porte le club — c'est le seul endroit qui dit lequel.
it('un club : un bouton nommé, qui passe par le pont de session', async () => {
  getMyClubs.mockResolvedValue([club('demo', 'Padel Club Démo')]);
  wrap();
  const btn = await screen.findByRole('button', { name: 'Espace club — Padel Club Démo' });
  fireEvent.click(btn);
  expect(goToClubAdmin).toHaveBeenCalledWith('demo', 'tok', 'demo');
});

it('plusieurs clubs : un menu qui les nomme', async () => {
  getMyClubs.mockResolvedValue([club('a', 'Club A'), club('b', 'Club B')]);
  wrap();
  fireEvent.click(await screen.findByRole('button', { name: 'Espace club' }));
  fireEvent.click(screen.getByRole('menuitem', { name: /Club B/ }));
  expect(goToClubAdmin).toHaveBeenCalledWith('b', 'tok', 'b');
});

it('Échap referme le menu sans naviguer', async () => {
  getMyClubs.mockResolvedValue([club('a', 'Club A'), club('b', 'Club B')]);
  wrap();
  fireEvent.click(await screen.findByRole('button', { name: 'Espace club' }));
  expect(screen.getByRole('menu')).toBeInTheDocument();
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  expect(goToClubAdmin).not.toHaveBeenCalled();
});
