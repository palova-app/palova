import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BenchBar } from '../../../components/tournament/BenchBar';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

const bench = [
  { userId: 'u1', firstName: 'Kevin', lastName: 'Vasseur', avatarUrl: null, phone: null, membershipNo: null, source: 'WALK_IN' as const, sex: null },
  { userId: 'u2', firstName: 'Sarah', lastName: 'Marchand', avatarUrl: null, phone: null, membershipNo: '111', source: 'FORFEIT' as const, sex: null },
];

const mount = (props: Partial<React.ComponentProps<typeof BenchBar>> = {}) => render(
  <ThemeProvider>
    <BenchBar bench={bench} onTapPlayer={jest.fn()} onAddWalkIn={jest.fn()} {...props} />
  </ThemeProvider>,
);

// Task 14 : le banc n'arme plus de mode de sélection — tap ouvre directement la feuille du
// joueur (portée par le parent, `MarkTable`).
it('tap un joueur du banc appelle onTapPlayer', async () => {
  const onTap = jest.fn();
  mount({ onTapPlayer: onTap });
  await userEvent.click(screen.getByText('Kevin Vasseur'));
  expect(onTap).toHaveBeenCalledWith('u1');
});

it('banc vide -> message neutre, pas de crash', () => {
  mount({ bench: [] });
  expect(screen.getByText(/personne au banc/i)).toBeInTheDocument();
});

it('tap sur + déclenche onAddWalkIn', async () => {
  const onAddWalkIn = jest.fn();
  mount({ onAddWalkIn });
  await userEvent.click(screen.getByRole('button', { name: /ajouter un retardataire/i }));
  expect(onAddWalkIn).toHaveBeenCalled();
});

// La provenance change ce que le J/A doit faire : un forfait attend un remplaçant, un
// retardataire venu seul attend un binôme.
it('distingue un forfait d\'un joueur venu sans binôme', () => {
  mount();
  expect(screen.getByText('forfait')).toBeInTheDocument();
  expect(screen.getByText('sans binôme')).toBeInTheDocument();
});
