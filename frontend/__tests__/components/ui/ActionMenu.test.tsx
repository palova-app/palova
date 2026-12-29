import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { ActionMenu } from '../../../components/ui/ActionMenu';

const items = [
  { label: 'Dupliquer', icon: 'copy' as const, onClick: jest.fn() },
  { separator: true as const },
  { label: 'Annuler le tournoi', icon: 'x' as const, tone: 'danger' as const, onClick: jest.fn() },
];

function renderMenu(onClose = jest.fn()) {
  render(<ThemeProvider><ActionMenu label="Actions — Open de printemps" items={items} onClose={onClose} /></ThemeProvider>);
  return onClose;
}

beforeEach(() => jest.clearAllMocks());

it('nomme le menu avec l’objet concerné', () => {
  renderMenu();
  expect(screen.getByRole('dialog', { name: 'Actions — Open de printemps' })).toBeInTheDocument();
});

it('rend les items dans l’ordre', () => {
  renderMenu();
  const labels = screen.getAllByRole('button').map((b) => b.textContent);
  expect(labels).toEqual(['Dupliquer', 'Annuler le tournoi']);
});

it('un clic déclenche l’action puis ferme', () => {
  const onClose = renderMenu();
  fireEvent.click(screen.getByRole('button', { name: 'Dupliquer' }));
  expect(items[0].onClick).toHaveBeenCalled();
  expect(onClose).toHaveBeenCalled();
});

it('le clic sur le voile ferme sans rien déclencher', () => {
  const onClose = renderMenu();
  fireEvent.click(screen.getByTestId('menu-overlay'));
  expect(onClose).toHaveBeenCalled();
  expect(items[0].onClick).not.toHaveBeenCalled();
});

it('Échap ferme', () => {
  const onClose = renderMenu();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(onClose).toHaveBeenCalled();
});
