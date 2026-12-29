import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PlacePicker } from '@/components/tournament/PlacePicker';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import type { OpenSlot } from '@/lib/tournament/markTable';

const slots: OpenSlot[] = [
  { regId: 'r1', side: 'PARTNER', playerName: 'Andre T', partnerName: 'Bernard T', presence: 'ABSENT', ineligible: null },
  { regId: 'r2', side: 'CAPTAIN', playerName: 'Hugo T', partnerName: 'Theo T', presence: 'UNSEEN', ineligible: 'ne convient pas avec Theo' },
];
const lonely = [{ userId: 'b1', firstName: 'Leo', lastName: 'M', avatarUrl: null }];

function setup(onTakeSlot = jest.fn(), onPairWith = jest.fn(), onRemove?: () => void) {
  render(
    <ThemeProvider>
      <PlacePicker playerName="Marie D" slots={slots} lonely={lonely}
        onTakeSlot={onTakeSlot} onPairWith={onPairWith} onRemove={onRemove} onClose={jest.fn()} />
    </ThemeProvider>,
  );
  return { onTakeSlot, onPairWith };
}

it('titre la feuille par le joueur A PLACER', () => {
  setup();
  expect(screen.getByText(/où placer marie d/i)).toBeInTheDocument();
});

it('nomme le joueur remplace ET le coequipier qui reste', () => {
  setup();
  expect(screen.getByRole('button', { name: /à la place de andre t.*bernard t/i })).toBeInTheDocument();
});

it('remonte la place choisie', async () => {
  const { onTakeSlot } = setup();
  await userEvent.click(screen.getByRole('button', { name: /à la place de andre t/i }));
  expect(onTakeSlot).toHaveBeenCalledWith(slots[0]);
});

it('une place ineligible est desactivee', () => {
  setup();
  expect(screen.getByRole('button', { name: /à la place de hugo t/i })).toBeDisabled();
});

it('proposer un appariement avec un autre joueur seul', async () => {
  const { onPairWith } = setup();
  await userEvent.click(screen.getByRole('button', { name: /avec leo m/i }));
  expect(onPairWith).toHaveBeenCalledWith('b1');
});

it('sans onRemove, pas de lien de retrait (repli silencieux)', () => {
  setup();
  expect(screen.queryByRole('button', { name: /retirer .* du banc/i })).not.toBeInTheDocument();
});

it('onRemove fourni : un lien « Retirer … du banc » le déclenche', async () => {
  const onRemove = jest.fn();
  setup(jest.fn(), jest.fn(), onRemove);
  await userEvent.click(screen.getByRole('button', { name: /retirer marie d du banc/i }));
  expect(onRemove).toHaveBeenCalled();
});
