import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { ResultsToConfirm } from '@/components/match/ResultsToConfirm';

jest.mock('@/lib/api', () => ({
  __esModule: true,
  api: { getMatchesToConfirm: jest.fn(), confirmMatch: jest.fn(), correctMatchScore: jest.fn() },
  assetUrl: (u: string) => u,
}));
import { api } from '@/lib/api';

const row = {
  matchId: 'm1', playedAt: '2026-07-20T18:00:00Z', sets: [[6, 4], [6, 2]],
  competitive: true, confirmDeadline: '2026-07-23T18:00:00Z',
  club: { slug: 'arena', name: 'Padel Arena', timezone: 'Europe/Paris' },
  resourceName: 'Court 1',
  players: [
    { userId: 'u1', firstName: 'Lucas', lastName: 'Moreau', avatarUrl: null, team: 1 },
    { userId: 'u2', firstName: 'Jean', lastName: 'Dupont', avatarUrl: null, team: 1 },
    { userId: 'u3', firstName: 'Celine', lastName: 'Barbier', avatarUrl: null, team: 2 },
    { userId: 'u4', firstName: 'Melanie', lastName: 'Bernard', avatarUrl: null, team: 2 },
  ],
};

const wrap = (props = {}) => render(<ThemeProvider><ResultsToConfirm token="t" {...props} /></ThemeProvider>);

beforeEach(() => {
  (api.getMatchesToConfirm as jest.Mock).mockReset();
  (api.confirmMatch as jest.Mock).mockReset().mockResolvedValue({ ok: true });
});

it('n\'affiche rien quand la liste est vide', async () => {
  (api.getMatchesToConfirm as jest.Mock).mockResolvedValue([]);
  const { container } = wrap();
  await waitFor(() => expect(api.getMatchesToConfirm).toHaveBeenCalled());
  expect(container.textContent).not.toContain('confirmer');
});

it('regroupe les matchs dans une seule carte (en-tête compté) et filtre par club', async () => {
  (api.getMatchesToConfirm as jest.Mock).mockResolvedValue([
    row,
    { ...row, matchId: 'm2' },
    { ...row, matchId: 'm3', club: { ...row.club, slug: 'autre' } },
  ]);
  wrap({ clubSlug: 'arena' });
  await waitFor(() => expect(screen.getByText('Résultats à confirmer · 2')).toBeInTheDocument());
});

it('titre singulier quand un seul match', async () => {
  (api.getMatchesToConfirm as jest.Mock).mockResolvedValue([row]);
  wrap();
  await waitFor(() => expect(screen.getByText('Résultat à confirmer')).toBeInTheDocument());
});

it('affiche les deux équipes, le score et la chip Amicale si amicale', async () => {
  (api.getMatchesToConfirm as jest.Mock).mockResolvedValue([{ ...row, competitive: false }]);
  const { container } = wrap();
  await waitFor(() => expect(container.textContent).toContain('Lucas & Jean'));
  expect(container.textContent).toContain('Celine & Melanie');
  expect(screen.getByText(/6-4, 6-2/)).toBeInTheDocument();
  expect(screen.getByText('Amicale')).toBeInTheDocument();
});

it('chaque nom de joueur est un lien vers son profil', async () => {
  (api.getMatchesToConfirm as jest.Mock).mockResolvedValue([row]);
  wrap();
  await waitFor(() => expect(screen.getByRole('link', { name: 'Lucas' })).toBeInTheDocument());
  expect(screen.getByRole('link', { name: 'Lucas' })).toHaveAttribute('href', '/joueurs/u1');
  expect(screen.getByRole('link', { name: 'Jean' })).toHaveAttribute('href', '/joueurs/u2');
  expect(screen.getByRole('link', { name: 'Celine' })).toHaveAttribute('href', '/joueurs/u3');
  expect(screen.getByRole('link', { name: 'Melanie' })).toHaveAttribute('href', '/joueurs/u4');
});

it('confirmer appelle l\'API et rafraîchit', async () => {
  (api.getMatchesToConfirm as jest.Mock)
    .mockResolvedValueOnce([row])
    .mockResolvedValueOnce([]);
  const onChanged = jest.fn();
  wrap({ onChanged });
  await waitFor(() => expect(screen.getByText('Confirmer')).toBeInTheDocument());
  fireEvent.click(screen.getByText('Confirmer'));
  await waitFor(() => expect(api.confirmMatch).toHaveBeenCalledWith('m1', 't'));
  await waitFor(() => expect(onChanged).toHaveBeenCalled());
  expect(api.getMatchesToConfirm).toHaveBeenCalledTimes(2);
});

// Le club n'arbitre plus (2026-09-22) : on confirme, ou on propose un autre score.
it('aucun bouton « Contester »', async () => {
  (api.getMatchesToConfirm as jest.Mock).mockResolvedValue([row]);
  wrap();
  await screen.findByRole('button', { name: 'Autre score' });
  expect(screen.queryByText('Contester')).toBeNull();
});

// Proposer un autre score. La feuille s'ouvre en mode « manches seulement » — le type de
// partie n'y est pas corrigeable.
describe('bouton Autre score', () => {
  it('ouvre la feuille en mode correction, sans réglage Classée/Amicale', async () => {
    (api.getMatchesToConfirm as jest.Mock).mockResolvedValue([row]);
    wrap();
    await screen.findByRole('button', { name: 'Autre score' });
    fireEvent.click(screen.getByRole('button', { name: 'Autre score' }));
    expect(screen.getByRole('heading', { name: /Corriger le score/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Amicale$/ })).toBeNull();
  });
});

/**
 * L'échéance décide de ce qui devient DÉFINITIF, et la fenêtre ne fait que 24 h : sans l'heure,
 * « Validé d'office le 23 juil. » laisse croire qu'on a la journée entière. Heure du CLUB, comme
 * la date de jeu juste au-dessus.
 */
it('l échéance de validation d office porte l heure, pas seulement le jour', async () => {
  (api.getMatchesToConfirm as jest.Mock).mockResolvedValue([row]);
  const { container } = wrap();
  await waitFor(() => expect(container.textContent).toContain('Validé d\'office'));
  expect(container.textContent).toContain('Validé d\'office le 23 juil. · 20h00');
});

it('en désaccord, l échéance annonce une annulation', async () => {
  (api.getMatchesToConfirm as jest.Mock).mockResolvedValue([{ ...row, disputedAt: '2026-07-22T10:00:00Z' }]);
  const { container } = wrap();
  await waitFor(() => expect(container.textContent).toContain('Sans accord, annulé le 23 juil. · 20h00'));
});
