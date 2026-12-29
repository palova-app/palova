import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MarkTableJournal } from '@/components/tournament/MarkTableJournal';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';

const entries = [{ id: 'l1', kind: 'REPLACE', data: { removedName: 'Bernard X', newName: 'Kevin Vasseur' }, actorName: 'Vous', createdAt: new Date().toISOString() }];

function setup(props: Partial<React.ComponentProps<typeof MarkTableJournal>> = {}) {
  return render(
    <ThemeProvider>
      <MarkTableJournal entries={entries} {...props} />
    </ThemeProvider>,
  );
}

it('replié par défaut, affiche la dernière ligne au dépli', async () => {
  setup();
  expect(screen.queryByText(/vasseur/i)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /journal/i }));
  expect(screen.getByText(/vasseur/i)).toBeInTheDocument();
});

it('affiche un message quand le journal est vide', async () => {
  setup({ entries: [] });
  await userEvent.click(screen.getByRole('button', { name: /journal/i }));
  expect(screen.getByText(/aucune intervention/i)).toBeInTheDocument();
});

it('le bouton expose aria-expanded (convention accessibilité du dépôt)', async () => {
  setup();
  const toggle = screen.getByRole('button', { name: /journal/i });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await userEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
});
