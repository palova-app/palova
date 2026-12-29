import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { MyMatchesList } from '@/components/match/MyMatchesList';

jest.mock('@/lib/api', () => ({
  __esModule: true,
  assetUrl: () => null,
  api: {
    confirmMatch: jest.fn().mockResolvedValue({ ok: true }),
    remindMatch: jest.fn().mockResolvedValue({ reminded: 1 }),
    getMatchComments: jest.fn().mockResolvedValue({ status: 'DISPUTED', comments: [] }),
  },
}));
import { api } from '@/lib/api';

const renderWithTheme = (ui: React.ReactNode) => render(<ThemeProvider>{ui}</ThemeProvider>);

const base = {
  matchId: 'm1', reservationId: 'r1', status: 'PENDING',
  sets: [[6, 4], [6, 3]] as [number, number][],
  playedAt: '2026-06-20T16:30:00Z', confirmDeadline: new Date(Date.now() + 3 * 86400000).toISOString(), winningTeam: 1, myTeam: 2,
  myConfirmation: 'PENDING', ratingAfter: null, needsMyConfirmation: true,
  club: { name: 'Padel Arena Paris' }, sport: { name: 'Padel' },
  resource: { name: 'Court 2' },
  players: [
    { userId: 'u1', team: 2, firstName: 'Emil', lastName: 'Norvilede', isMe: true, confirmation: 'CONFIRMED' },
    { userId: 'u2', team: 2, firstName: 'Marie', lastName: 'Durand', isMe: false, confirmation: 'CONFIRMED' },
    { userId: 'u3', team: 1, firstName: 'Paul', lastName: 'Roy', isMe: false, confirmation: 'PENDING' },
    { userId: 'u4', team: 1, firstName: 'Lea', lastName: 'Martin', isMe: false, confirmation: 'PENDING' },
  ],
};
const matches = [base];

// Retrait du pseudo (2026-07-29) : la fixture en garde un EXPRÈS — les payloads le portent
// encore — pour verrouiller qu'il n'est plus jamais préféré au nom.
it('affiche le nom d un joueur même quand le payload porte un pseudo', () => {
  const withPseudo = [{ ...base, players: base.players.map((p) =>
    p.userId === 'u2' ? { ...p, pseudo: 'padlo' } : p) }];
  renderWithTheme(<MyMatchesList matches={withPseudo as any} token="t" onChanged={jest.fn()} />);
  expect(screen.getByText(/Marie Durand/)).toBeInTheDocument();
  expect(screen.queryByText('padlo')).not.toBeInTheDocument();
});

it('le nom de chaque autre joueur est un lien vers son profil, pas « Vous »', () => {
  renderWithTheme(<MyMatchesList matches={matches as any} token="t" onChanged={jest.fn()} />);
  expect(screen.getByRole('link', { name: 'Marie Durand' })).toHaveAttribute('href', '/joueurs/u2');
  expect(screen.getByRole('link', { name: 'Paul Roy' })).toHaveAttribute('href', '/joueurs/u3');
  expect(screen.getByRole('link', { name: 'Lea Martin' })).toHaveAttribute('href', '/joueurs/u4');
  expect(screen.queryByRole('link', { name: 'Vous' })).not.toBeInTheDocument();
});

it('affiche le tableau de score, partenaire, adversaires, club et terrain', async () => {
  const onChanged = jest.fn();
  renderWithTheme(<MyMatchesList matches={matches as any} token="t" onChanged={onChanged} />);
  // Tableau de score : ma ligne (équipe 2) → 4 et 3 ; adversaires (équipe 1) → 6 et 6.
  expect(screen.getByText('Vous')).toBeInTheDocument();
  expect(screen.getAllByText('6')).toHaveLength(2);
  expect(screen.getByText('4')).toBeInTheDocument();
  expect(screen.getByText('3')).toBeInTheDocument();
  expect(screen.getByText(/Marie Durand/)).toBeInTheDocument();
  expect(screen.getByText(/Paul Roy/)).toBeInTheDocument();
  expect(screen.getByText(/Lea Martin/)).toBeInTheDocument();
  expect(screen.getByText(/Padel Arena Paris/)).toBeInTheDocument();
  expect(screen.getByText(/Court 2/)).toBeInTheDocument();
  fireEvent.click(screen.getByText('Confirmer'));
  await waitFor(() => expect(api.confirmMatch).toHaveBeenCalledWith('m1', 't'));
  expect(onChanged).toHaveBeenCalled();
});

/**
 * Celui qui SAISIT le score est confirmé d'office : `needsMyConfirmation` est faux pour lui dès
 * la première seconde. Il doit quand même pouvoir corriger sa faute de frappe, ou répondre à la
 * proposition de l'autre équipe. « Confirmer », lui, reste réservé à qui doit se prononcer.
 */
it('l auteur du score peut proposer un autre score sans avoir à le confirmer', () => {
  renderWithTheme(<MyMatchesList matches={[{ ...base, needsMyConfirmation: false }] as any} token="t" onChanged={() => {}} />);
  expect(screen.getByText('Autre score')).toBeInTheDocument();
  expect(screen.queryByText('Confirmer')).toBeNull();
});

// Le club n'arbitre plus (2026-09-22) : plus de bouton « Contester », on propose son score.
it('aucun bouton « Contester »', () => {
  renderWithTheme(<MyMatchesList matches={[{ ...base }] as any} token="t" onChanged={() => {}} />);
  expect(screen.queryByText('Contester')).toBeNull();
});

it('un match tranché n accepte plus d autre score', () => {
  const settled = { ...base, status: 'CONFIRMED', needsMyConfirmation: false };
  renderWithTheme(<MyMatchesList matches={[settled] as any} token="t" onChanged={() => {}} />);
  expect(screen.queryByText('Autre score')).toBeNull();
});

it('en désaccord, annonce que le match sera annulé à l échéance', () => {
  const disagree = { ...base, disputedAt: '2026-06-10T12:00:00Z', confirmDeadline: '2099-01-01T10:00:00Z' };
  renderWithTheme(<MyMatchesList matches={[disagree] as any} token="t" onChanged={() => {}} />);
  expect(screen.getByText('Pas d’accord')).toBeInTheDocument();
  expect(screen.getByText(/Sans accord, le match sera annulé/)).toBeInTheDocument();
});

it('marque un résultat pour le fun (competitive=false)', () => {
  renderWithTheme(<MyMatchesList matches={[{ ...base, competitive: false }] as any} token="t" onChanged={() => {}} />);
  expect(screen.getByText('Amicale')).toBeInTheDocument();
});

it('un match classé ne montre pas « Amicale »', () => {
  renderWithTheme(<MyMatchesList matches={[{ ...base, competitive: true }] as any} token="t" onChanged={() => {}} />);
  expect(screen.queryByText('Amicale')).toBeNull();
});

it('affiche Victoire quand mon équipe gagne', () => {
  renderWithTheme(<MyMatchesList matches={[{ ...base, status: 'CONFIRMED', winningTeam: 2, needsMyConfirmation: false }] as any} token="t" onChanged={() => {}} />);
  expect(screen.getByText('Victoire')).toBeInTheDocument();
});

// Le fil sert à s'expliquer avant de proposer un autre score : ouvert tant que rien n'est tranché.
it('un match en attente propose la discussion, même sans message', () => {
  renderWithTheme(<MyMatchesList matches={[{ ...base, commentCount: 0 }] as any} token="t" onChanged={() => {}} />);
  expect(screen.getByText(/Discussion/)).toBeInTheDocument();
});

it('affiche le compteur de validations et le compte à rebours d auto-validation', () => {
  renderWithTheme(<MyMatchesList matches={matches as any} token="t" onChanged={jest.fn()} />);
  expect(screen.getByText('2/4 validé')).toBeInTheDocument();
  expect(screen.getByText(/Se valide automatiquement/i)).toBeInTheDocument();
});

it('affiche « Clôture en cours » quand le délai est déjà passé', () => {
  const late = [{ ...base, confirmDeadline: '2020-01-01T00:00:00Z' }];
  renderWithTheme(<MyMatchesList matches={late as any} token="t" onChanged={jest.fn()} />);
  expect(screen.getByText(/Clôture en cours/i)).toBeInTheDocument();
});

it('relance les joueurs en attente au clic', async () => {
  renderWithTheme(<MyMatchesList matches={matches as any} token="t" onChanged={jest.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /Relancer/i }));
  await waitFor(() => expect(api.remindMatch).toHaveBeenCalledWith('m1', 't'));
  expect(await screen.findByText(/Relance envoyée/i)).toBeInTheDocument();
});

it('affiche « déjà relancé » sur 429', async () => {
  (api.remindMatch as jest.Mock).mockRejectedValueOnce(new Error('RATE_LIMITED'));
  renderWithTheme(<MyMatchesList matches={matches as any} token="t" onChanged={jest.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /Relancer/i }));
  expect(await screen.findByText(/Déjà relancé/i)).toBeInTheDocument();
});

it('pas de bouton Relancer si tous les autres ont validé', () => {
  const done = [{ ...base, players: base.players.map((p) => ({ ...p, confirmation: 'CONFIRMED' })) }];
  renderWithTheme(<MyMatchesList matches={done as any} token="t" onChanged={jest.fn()} />);
  expect(screen.queryByRole('button', { name: /Relancer/i })).toBeNull();
});

it('limite l’affichage à 10 matchs et révèle le reste via « Charger plus »', () => {
  const many = Array.from({ length: 23 }, (_, i) => ({ ...base, matchId: `m${i}`, needsMyConfirmation: false }));
  renderWithTheme(<MyMatchesList matches={many as any} token="t" onChanged={jest.fn()} />);
  expect(screen.getAllByText(/Padel Arena Paris/)).toHaveLength(10);
  fireEvent.click(screen.getByRole('button', { name: 'Charger plus' }));
  expect(screen.getAllByText(/Padel Arena Paris/)).toHaveLength(20);
  fireEvent.click(screen.getByRole('button', { name: 'Charger plus' }));
  expect(screen.getAllByText(/Padel Arena Paris/)).toHaveLength(23);
  expect(screen.queryByRole('button', { name: 'Charger plus' })).toBeNull();
});

it('pas de « Charger plus » sous le seuil d’une page', () => {
  renderWithTheme(<MyMatchesList matches={matches as any} token="t" onChanged={jest.fn()} />);
  expect(screen.queryByRole('button', { name: 'Charger plus' })).toBeNull();
});

// Proposer un autre score : la seule réponse à un désaccord, le club n'arbitre plus.
describe('bouton Autre score', () => {
  it('ouvre la feuille en mode correction, pré-remplie et sans réglage Classée/Amicale', () => {
    renderWithTheme(<MyMatchesList matches={matches as any} token="t" onChanged={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Autre score' }));
    expect(screen.getByRole('heading', { name: /Corriger le score/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Amicale$/ })).toBeNull();
    // La grille arrive avec le score en cours (6-4 / 6-3).
    expect(screen.getByTestId('cell-0-1')).toHaveTextContent('6');
    expect(screen.getByTestId('cell-1-2')).toHaveTextContent('3');
  });

  /**
   * Ancienne règle, retirée le 2026-08-16 : le bouton suivait `needsMyConfirmation`, donc
   * échappait justement à l'auteur du score et à celui qui venait de corriger. Il ne dépend
   * plus que de « rien n'est encore tranché ».
   */
  it('disparaît dès que le match est tranché', () => {
    const settled = [{ ...base, status: 'CONFIRMED', needsMyConfirmation: false }];
    renderWithTheme(<MyMatchesList matches={settled as any} token="t" onChanged={jest.fn()} />);
    expect(screen.queryByRole('button', { name: 'Autre score' })).toBeNull();
  });
});
