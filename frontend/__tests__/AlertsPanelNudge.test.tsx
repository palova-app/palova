import { render, screen } from '@testing-library/react';
import { AlertsPanel, AlertsPanelRow } from '../components/alerts/AlertsPanel';
import { ThemeProvider } from '../lib/theme/ThemeProvider';

jest.mock('../lib/hooks/usePush', () => ({
  usePush: () => ({ status: 'default', subscribe: jest.fn(), unsubscribe: jest.fn() }),
}));
jest.mock('../lib/hooks/useInstallPrompt', () => ({
  useInstallPrompt: () => ({ state: 'hidden', promptInstall: jest.fn() }),
}));
jest.mock('../lib/hooks/useAuth', () => ({
  useAuth: () => ({ token: 'tok', clubId: null, ready: true }),
}));

const rows: AlertsPanelRow[] = [{ id: 'a1', main: 'mar. 8h → 9h', sub: '', recurring: false }];

const wrap = (r: AlertsPanelRow[]) => render(
  <ThemeProvider>
    <AlertsPanel rows={r} maxOneOff={3} maxRecurring={2} emptyLabel="Aucune alerte active."
      nudgeReason="Vous serez prévenu dès qu’un créneau se libère."
      onDeleteAlert={() => {}} onCreateAlert={() => {}} />
  </ThemeProvider>,
);

describe('AlertsPanel — invitation au push', () => {
  it('invite dès qu’une alerte existe', () => {
    wrap(rows);
    expect(screen.getByText('Vous serez prévenu dès qu’un créneau se libère.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Activer' })).toBeInTheDocument();
  });

  // Un panneau vide ne promet rien : il n'y a rien à activer.
  it('n’invite pas quand il n’y a aucune alerte', () => {
    wrap([]);
    expect(screen.queryByRole('button', { name: 'Activer' })).toBeNull();
  });
});
