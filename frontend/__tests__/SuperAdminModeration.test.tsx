import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import SuperAdminModerationPage from '@/app/superadmin/moderation/page';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';

jest.mock('@/lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 't', ready: true }) }));

jest.mock('@/lib/api', () => ({
  assetUrl: (u: string) => u,
  api: {
    platformListReports: jest.fn(),
    platformResolveReport: jest.fn(),
    platformReportImage: jest.fn(),
  },
}));

const REPORT = {
  id: 'rep-2', reason: 'HARASSMENT', detail: null, status: 'OPEN', resolution: null,
  createdAt: '2026-07-14T10:00:00.000Z', resolvedAt: null,
  reporter: { id: 'r1', firstName: 'Marie', lastName: 'D' },
  message: { id: 'dm1', body: 'message privé signalé', deleted: false, createdAt: '2026-07-14T09:55:00.000Z', author: { id: 'a1', firstName: 'Léo', lastName: 'B' }, hasImage: false },
  conversationId: 'c1',
};

function renderPage() {
  const { api } = require('@/lib/api');
  api.platformListReports.mockResolvedValue({ items: [REPORT] });
  api.platformResolveReport.mockResolvedValue({ ...REPORT, status: 'RESOLVED', resolution: 'DELETED' });
  return render(<ThemeProvider><SuperAdminModerationPage /></ThemeProvider>);
}

it('affiche un signalement DM ouvert', async () => {
  renderPage();
  await waitFor(() => expect(screen.getByText('message privé signalé')).toBeInTheDocument());
  expect(screen.getByText(/harcèlement/i)).toBeInTheDocument();
});

it('Supprimer le message appelle platformResolveReport DELETE après confirmation', async () => {
  const { api } = require('@/lib/api');
  renderPage();
  await waitFor(() => screen.getByText('message privé signalé'));
  fireEvent.click(screen.getByRole('button', { name: /supprimer le message/i }));
  fireEvent.click(screen.getByRole('button', { name: /^supprimer$/i }));
  await waitFor(() => expect(api.platformResolveReport).toHaveBeenCalledWith('rep-2', 'DELETE', 't'));
});

it('Rejeter appelle platformResolveReport REJECT', async () => {
  const { api } = require('@/lib/api');
  renderPage();
  await waitFor(() => screen.getByText('message privé signalé'));
  fireEvent.click(screen.getByRole('button', { name: /rejeter/i }));
  await waitFor(() => expect(api.platformResolveReport).toHaveBeenCalledWith('rep-2', 'REJECT', 't'));
});

it('limite l’historique à 10 et révèle le reste via « Charger plus »', async () => {
  const { api } = require('@/lib/api');
  const resolved = Array.from({ length: 13 }, (_, i) => ({
    ...REPORT, id: `res-${i}`, status: 'RESOLVED', resolution: 'DELETED', resolvedAt: '2026-07-14T22:30:00.000Z',
    message: { ...REPORT.message, body: `contenu ${i}` },
  }));
  api.platformListReports.mockResolvedValue({ items: resolved });
  render(<ThemeProvider><SuperAdminModerationPage /></ThemeProvider>);

  await screen.findByText('Historique (13)');
  expect(screen.getByText('contenu 9')).toBeInTheDocument();
  expect(screen.queryByText('contenu 10')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Charger plus' }));
  expect(await screen.findByText('contenu 12')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Charger plus' })).not.toBeInTheDocument();
});
