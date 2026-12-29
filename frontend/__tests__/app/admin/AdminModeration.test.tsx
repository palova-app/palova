import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import AdminModerationPage from '@/app/admin/moderation/page';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';

jest.mock('@/lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 't', ready: true }) }));
const mockClub: Record<string, unknown> = { id: 'club-demo', accentColor: '#d6ff3f' };
jest.mock('@/lib/club/ClubProvider', () => ({ useClub: () => ({ club: mockClub }) }));

jest.mock('@/lib/api', () => ({
  assetUrl: (u: string) => u,
  api: {
    adminListReports: jest.fn(),
    adminResolveReport: jest.fn(),
    getClubMatches: jest.fn(),
  },
}));

const REPORT = {
  id: 'rep-1', reason: 'SPAM', detail: 'gênant', status: 'OPEN', resolution: null,
  createdAt: '2026-07-14T10:00:00.000Z', resolvedAt: null,
  reporter: { id: 'r1', firstName: 'Marie', lastName: 'D' },
  message: { id: 'm1', body: 'contenu signalé', deleted: false, createdAt: '2026-07-14T09:55:00.000Z', author: { id: 'a1', firstName: 'Léo', lastName: 'B' } },
  match: { reservationId: 'resa-1', startTime: '2026-07-14T18:00:00.000Z', resourceName: 'Court 1' },
};

function renderPage() {
  const { api } = require('@/lib/api');
  api.adminListReports.mockResolvedValue({ items: [REPORT] });
  api.adminResolveReport.mockResolvedValue({ ...REPORT, status: 'RESOLVED', resolution: 'DELETED' });
  if (!api.getClubMatches.mock.results.length) api.getClubMatches.mockResolvedValue([]);
  return render(<ThemeProvider><AdminModerationPage /></ThemeProvider>);
}

it('affiche un signalement ouvert avec l extrait du message et le motif', async () => {
  renderPage();
  await waitFor(() => expect(screen.getByText('contenu signalé')).toBeInTheDocument());
  expect(screen.getByText(/spam/i)).toBeInTheDocument();
  expect(screen.getByText(/court 1/i)).toBeInTheDocument();
});

it('Supprimer le message appelle adminResolveReport avec DELETE après confirmation', async () => {
  const { api } = require('@/lib/api');
  renderPage();
  await waitFor(() => screen.getByText('contenu signalé'));
  fireEvent.click(screen.getByRole('button', { name: /supprimer le message/i }));
  fireEvent.click(screen.getByRole('button', { name: /^supprimer$/i }));
  await waitFor(() => expect(api.adminResolveReport).toHaveBeenCalledWith('club-demo', 'rep-1', 'DELETE', 't'));
});

it('Rejeter appelle adminResolveReport avec REJECT', async () => {
  const { api } = require('@/lib/api');
  renderPage();
  await waitFor(() => screen.getByText('contenu signalé'));
  fireEvent.click(screen.getByRole('button', { name: /rejeter/i }));
  await waitFor(() => expect(api.adminResolveReport).toHaveBeenCalledWith('club-demo', 'rep-1', 'REJECT', 't'));
});

it('historique déplié par défaut, avec le detail complet (message, auteur, terrain, signaleur)', async () => {
  const { api } = require('@/lib/api');
  const resolved = {
    ...REPORT, id: 'rep-2', status: 'RESOLVED', resolution: 'DELETED', resolvedAt: '2026-07-14T22:30:00.000Z',
    // même tombstoné, le backend renvoie le corps réel à la vue staff (audit du signalement) :
    message: { ...REPORT.message, id: 'm2', body: 'contenu signalé' },
  };
  api.adminListReports.mockResolvedValue({ items: [resolved] });
  render(<ThemeProvider><AdminModerationPage /></ThemeProvider>);
  expect(await screen.findByText('Supprimé')).toBeInTheDocument();
  expect(screen.getByText('contenu signalé')).toBeInTheDocument();
  expect(screen.getByText(/léo b/i)).toBeInTheDocument();
  expect(screen.getByText(/court 1/i)).toBeInTheDocument();
  expect(screen.getByText(/signalé par marie d/i)).toBeInTheDocument();
});

it('limite l’historique à 10 et révèle le reste via « Charger plus » (« À traiter » reste entier)', async () => {
  const { api } = require('@/lib/api');
  const resolved = Array.from({ length: 15 }, (_, i) => ({
    ...REPORT, id: `res-${i}`, status: 'RESOLVED', resolution: 'DELETED', resolvedAt: '2026-07-14T22:30:00.000Z',
    detail: `détail ${i}`,
  }));
  const open = Array.from({ length: 3 }, (_, i) => ({ ...REPORT, id: `open-${i}`, detail: `ouvert ${i}` }));
  api.adminListReports.mockResolvedValue({ items: [...open, ...resolved] });
  render(<ThemeProvider><AdminModerationPage /></ThemeProvider>);

  await screen.findByText('À traiter');
  expect(screen.getByText('· 3')).toBeInTheDocument();
  // Les 3 signalements ouverts sont TOUS affichés (file de travail active, jamais plafonnée).
  expect(screen.getByText(/ouvert 2/)).toBeInTheDocument();
  expect(screen.getByText('Historique')).toBeInTheDocument();
  expect(screen.getByText('· 15')).toBeInTheDocument();
  expect(screen.getByText(/détail 9/)).toBeInTheDocument();
  expect(screen.queryByText(/détail 10/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Charger plus' }));
  expect(await screen.findByText(/détail 14/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Charger plus' })).not.toBeInTheDocument();
});

it('affiche un signalement de groupe de discussion (tournoi/event) avec son contexte, pas de terrain', async () => {
  const { api } = require('@/lib/api');
  const groupChatReport = {
    ...REPORT, id: 'rep-gc', match: undefined,
    groupChat: { kind: 'tournament', objectId: 't1', objectName: 'Open de Printemps' },
  };
  api.adminListReports.mockResolvedValue({ items: [groupChatReport] });
  render(<ThemeProvider><AdminModerationPage /></ThemeProvider>);
  await waitFor(() => expect(screen.getByText('contenu signalé')).toBeInTheDocument());
  expect(screen.getByText(/open de printemps/i)).toBeInTheDocument();
});

it('erreur de chargement (ex: FORBIDDEN) affiche un message au lieu de « Aucun signalement » silencieux', async () => {
  const { api } = require('@/lib/api');
  api.adminListReports.mockRejectedValue(new Error('FORBIDDEN'));
  render(<ThemeProvider><AdminModerationPage /></ThemeProvider>);
  expect(await screen.findByText(/réservée aux administrateurs/i)).toBeInTheDocument();
  expect(screen.queryByText('Aucun signalement.')).not.toBeInTheDocument();
});

describe('onglets d arbitrage', () => {
  afterEach(() => { delete mockClub.levelSystemEnabled; });

  it('club AVEC niveaux : l onglet des matchs confirmés est proposé, plus aucun onglet Litiges', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Matchs confirmés' })).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /Litiges/ })).not.toBeInTheDocument();
  });

  // Garde-fou repris de l'ex-entrée de menu /admin/matches : absorber une page ne doit pas
  // rendre visible ce qu'elle masquait. Sans système de niveau, pas de résultat de match.
  it('club SANS niveaux : aucun onglet matchs', async () => {
    mockClub.levelSystemEnabled = false;
    renderPage();
    await waitFor(() => expect(screen.getByText('contenu signalé')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Matchs confirmés' })).not.toBeInTheDocument();
  });
});

// Sans compteur sur les pastilles, on ouvre « Signalements », on voit « Aucun signalement en
// attente », et on repart. Le badge de la barre latérale dit qu'il y a du travail ; les
// pastilles disent LEQUEL.
describe('compteurs des onglets', () => {
  afterEach(() => { delete mockClub.levelSystemEnabled; });

  it('la file des messages en attente porte son compte', async () => {
    renderPage();
    expect(await screen.findByRole('button', { name: 'Messages · 1' })).toBeInTheDocument();
  });

  it('une file vide n’affiche AUCUN compte (un « · 0 » ferait du bruit)', async () => {
    const { api } = require('@/lib/api');
    api.adminListReports.mockResolvedValue({ items: [{ ...REPORT, status: 'RESOLVED' }] });
    render(<ThemeProvider><AdminModerationPage /></ThemeProvider>);
    expect(await screen.findByRole('button', { name: 'Messages' })).toBeInTheDocument();
  });

  it('« Matchs confirmés » ne porte jamais de compte : rien n’y est en attente', async () => {
    const { api } = require('@/lib/api');
    api.getClubMatches.mockResolvedValue([{ id: 'm1' }]);
    renderPage();
    expect(await screen.findByRole('button', { name: 'Matchs confirmés' })).toBeInTheDocument();
  });
});

// ⚠️ Résoudre un signalement n'agit que sur le message (supprimer / rejeter). Face à un
// récidiviste, le seul geste réel — bloquer son adhésion — vit sur la fiche membre, qui
// n'était atteignable depuis aucune surface de modération.
it('la carte d’un signalement mène à la fiche de l’auteur', async () => {
  renderPage();

  const lien = await screen.findByRole('link', { name: /voir la fiche de léo b/i });
  expect(lien).toHaveAttribute('href', '/admin/members/a1');
});
