import { render, screen } from '@testing-library/react';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { AgendaAdminCard } from '../../../components/admin/AgendaAdminCard';
import { ACCENTS } from '../../../lib/theme/theme';

it('rend le nœud `info` dans la ligne d’infos, pas dans les actions', () => {
  render(
    <ThemeProvider>
      <AgendaAdminCard
        icon="trophy" accent={ACCENTS.apricot} stripe="upcoming" tag="P500" title="Open"
        dateLabel="sam. 12 avril" now={new Date()} ratio={0.5} countLabel="9 / 12 binômes"
        info={<button>J/A : à désigner</button>}
        actions={<button>Modifier</button>}
      />
    </ThemeProvider>,
  );
  expect(screen.getByRole('button', { name: 'J/A : à désigner' })).toBeInTheDocument();
  expect(screen.getByText('9 / 12 binômes').parentElement)
    .toContainElement(screen.getByRole('button', { name: 'J/A : à désigner' }));
});
