import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PairComposer } from '@/components/tournament/PairComposer';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';

function setup(props: Partial<React.ComponentProps<typeof PairComposer>> = {}) {
  const onConfirm = jest.fn();
  const onOpenSearch = jest.fn();
  const onClear = jest.fn();
  render(
    <ThemeProvider>
      <PairComposer first={null} second={null} onOpenSearch={onOpenSearch} onClear={onClear}
        onConfirm={onConfirm} onClose={jest.fn()} {...props} />
    </ThemeProvider>,
  );
  return { onConfirm, onOpenSearch, onClear };
}

it('les deux emplacements sont vides et Ajouter est desactive', () => {
  setup();
  expect(screen.getByRole('button', { name: /ajouter/i })).toBeDisabled();
});

it('un emplacement rempli affiche le nom et reste incomplet', () => {
  setup({ first: { userId: 'u1', name: 'Marie D' } });
  expect(screen.getByText('Marie D')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /ajouter/i })).toBeDisabled();
});

it('deux emplacements remplis : Ajouter devient actif et remonte les deux ids', async () => {
  const { onConfirm } = setup({ first: { userId: 'u1', name: 'Marie D' }, second: { userId: 'u2', name: 'Leo M' } });
  const add = screen.getByRole('button', { name: /ajouter/i });
  expect(add).toBeEnabled();
  await userEvent.click(add);
  expect(onConfirm).toHaveBeenCalledWith('u1', 'u2');
});

it('taper un emplacement vide demande la recherche pour CET emplacement', async () => {
  const { onOpenSearch } = setup();
  await userEvent.click(screen.getByRole('button', { name: /choisir le joueur 2/i }));
  expect(onOpenSearch).toHaveBeenCalledWith('second');
});

it('retirer un emplacement rempli remonte le bon slot', async () => {
  const { onClear } = setup({ first: { userId: 'u1', name: 'Marie D' } });
  await userEvent.click(screen.getByRole('button', { name: /retirer marie d/i }));
  expect(onClear).toHaveBeenCalledWith('first');
});
