import { render, screen, act, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { DrawTv } from '../../../components/tournament/DrawTv';
import { api } from '../../../lib/api';
import type { PublicTournamentDraw } from '../../../lib/api';

jest.mock('@/lib/api');

const publicDraw = (): PublicTournamentDraw => ({
  tournament: { id: 't1', name: 'Open TMC du club', category: 'P100', gender: 'MEN', startTime: '2030-08-01T08:00:00.000Z', clubName: 'Padel Arena', clubSlug: 'demo', scoreFormat: 'B1', palette: 'BLEU' },
  drawStatus: 'RUNNING', size: 4, rounds: 2, teamCount: 4,
  matches: [
    {
      id: 'm1', round: 1, position: 1, label: 'Tour 1', bracketFrom: 1, bracketTo: 4,
      teamA: { players: ['Alice A', 'Anna B'], seed: 1 }, teamB: { players: ['Dan D', 'Dave E'], seed: 4 },
      teamABye: false, teamBBye: false, sets: null, winner: null, forfeitTeam: null, walkover: false,
      winnerRank: null, loserRank: null, startedAt: null, courtLabel: null, winnerToMatchId: 'm2', winnerToSlot: 1, loserToMatchId: null, loserToSlot: null,
    },
    {
      id: 'm2', round: 2, position: 1, label: 'Finale', bracketFrom: 1, bracketTo: 2,
      teamA: null, teamB: null, teamABye: false, teamBBye: false,
      sets: null, winner: null, forfeitTeam: null, walkover: false,
      winnerRank: 1, loserRank: 2, startedAt: null, courtLabel: null, winnerToMatchId: null, winnerToSlot: null, loserToMatchId: null, loserToSlot: null,
    },
  ],
  ranking: [],
});

const mount = () => render(<ThemeProvider><DrawTv tournamentId="t1" /></ThemeProvider>);

beforeEach(() => {
  jest.clearAllMocks();
  // L'écran de salle lit aussi le club (logo) et ses partenaires. Les deux sont PUBLICS et
  // silencieux : une télé sans logo ni partenaire reste une télé, donc le défaut est vide.
  // ⚠️ `jest.clearAllMocks()` efface les implémentations de l'automock : sans ces deux lignes
  // ici, chaque test rappelle une fonction qui rend `undefined` et le composant tombe.
  (api.getClubSponsors as jest.Mock).mockResolvedValue([]);
  (api.getClub as jest.Mock).mockResolvedValue({ id: 'c1', slug: 'demo', name: 'Padel Arena', logoUrl: null });
  // L'affiche d'attente lit la fiche du tournoi — silencieuse elle aussi : sans elle, la phrase
  // d'attente reste.
  (api.getTournament as jest.Mock).mockRejectedValue(new Error('NOT_FOUND'));
});

it('404 → écran d\'attente (il s\'allumera tout seul au lancement)', async () => {
  (api.getTournamentDraw as jest.Mock).mockRejectedValue(new Error('DRAW_NOT_AVAILABLE'));
  mount();
  expect(await screen.findByText(/s'ouvrira au lancement du tableau/)).toBeInTheDocument();
});

it('affiche le tournoi, les vues, et démarre sur « À jouer »', async () => {
  (api.getTournamentDraw as jest.Mock).mockResolvedValue(publicDraw());
  mount();
  expect(await screen.findByText('Open TMC du club')).toBeInTheDocument();
  // vue initiale : les matchs prêts, en grand
  expect(screen.getByRole('button', { name: 'À jouer' })).toHaveAttribute('aria-pressed', 'true');
  // le prochain match en affiche : un joueur par ligne, en très grand
  expect(screen.getAllByText('Alice A').length).toBeGreaterThanOrEqual(1);
  // aucune donnée sensible dans un écran public
  expect(document.body.textContent).not.toContain('userId');
  expect(document.body.textContent).not.toContain('reg-');
});

it('tourne toute seule vers la vue suivante après le délai', async () => {
  jest.useFakeTimers();
  try {
    (api.getTournamentDraw as jest.Mock).mockResolvedValue(publicDraw());
    mount();
    await act(async () => { await Promise.resolve(); }); // laisse la promesse de chargement se poser
    expect(screen.getByRole('button', { name: 'À jouer' })).toHaveAttribute('aria-pressed', 'true');
    await act(async () => { jest.advanceTimersByTime(12_500); });
    // Avant le premier score, la présentation des binômes suit « À jouer ».
    expect(screen.getByRole('button', { name: 'Les binômes' })).toHaveAttribute('aria-pressed', 'true');
  } finally {
    jest.useRealTimers();
  }
});

it('le bouton « Défilement auto » arrête la rotation, et la relance', async () => {
  jest.useFakeTimers();
  try {
    (api.getTournamentDraw as jest.Mock).mockResolvedValue(publicDraw());
    mount();
    await act(async () => { await Promise.resolve(); });
    const btn = screen.getByRole('button', { name: 'Arrêter le défilement automatique' });
    fireEvent.click(btn);
    expect(screen.getByText('Défilement arrêté')).toBeInTheDocument();
    await act(async () => { jest.advanceTimersByTime(30_000); });
    // arrêté : on reste sur la vue du départ
    expect(screen.getByRole('button', { name: 'À jouer' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Relancer le défilement automatique' }));
    await act(async () => { jest.advanceTimersByTime(12_500); });
    // Avant le premier score, la présentation des binômes suit « À jouer ».
    expect(screen.getByRole('button', { name: 'Les binômes' })).toHaveAttribute('aria-pressed', 'true');
  } finally {
    jest.useRealTimers();
  }
});

it('un segment cliqué change la vue à la main', async () => {
  (api.getTournamentDraw as jest.Mock).mockResolvedValue(publicDraw());
  mount();
  await screen.findByText('Open TMC du club');
  fireEvent.click(screen.getByRole('button', { name: 'Finales' }));
  expect(screen.getByRole('button', { name: 'Finales' })).toHaveAttribute('aria-pressed', 'true');
  // la finale attend ses équipes : provenance affichée à la place des noms
  expect(screen.getByText('Vainqueur M1')).toBeInTheDocument();
});

it('le sous-titre du header affiche le libellé court du format de score', async () => {
  (api.getTournamentDraw as jest.Mock).mockResolvedValue(publicDraw());
  mount();
  await screen.findByText('Open TMC du club');
  // B1 → « 2 sets + super TB » (formatShort)
  expect(screen.getByText(/2 sets \+ super TB/)).toBeInTheDocument();
});

it('un match en cours fait apparaître « En ce moment » en tête de rotation, avec chrono et terrain', async () => {
  jest.useFakeTimers();
  try {
    const fixedNow = new Date('2026-07-29T12:00:00.000Z');
    jest.setSystemTime(fixedNow);
    const draw = publicDraw();
    draw.matches[0].startedAt = new Date(fixedNow.getTime() - 23 * 60_000).toISOString();
    draw.matches[0].courtLabel = 'Court 2';
    (api.getTournamentDraw as jest.Mock).mockResolvedValue(draw);
    mount();
    await act(async () => { await Promise.resolve(); }); // laisse la promesse de chargement se poser
    // vue initiale : « En ce moment » avant « À jouer »
    expect(screen.getByRole('button', { name: 'En ce moment' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByText('Alice A / Anna B').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Court 2', { exact: false }).length).toBeGreaterThanOrEqual(1);
    // le chrono avance à la SECONDE sur la télé
    expect(screen.getAllByText(/23:00/).length).toBeGreaterThanOrEqual(1);
  } finally {
    jest.useRealTimers();
  }
});

it('sans match en cours, « En ce moment » n\'apparaît pas dans la rotation', async () => {
  (api.getTournamentDraw as jest.Mock).mockResolvedValue(publicDraw());
  mount();
  await screen.findByText('Open TMC du club');
  expect(screen.queryByRole('button', { name: 'En ce moment' })).not.toBeInTheDocument();
});

it('avant le lancement, l\'affiche du tournoi remplace la phrase d\'attente', async () => {
  (api.getTournamentDraw as jest.Mock).mockRejectedValue(new Error('DRAW_NOT_AVAILABLE'));
  (api.getTournament as jest.Mock).mockResolvedValue({
    id: 't1', name: 'Open de la Rentrée', category: 'P250', startTime: '2099-09-28T09:00:00.000Z',
    palette: 'BLEU', club: { slug: 'demo', name: 'Padel Arena', timezone: 'Europe/Paris' },
  });
  mount();
  expect(await screen.findByText('Open de la Rentrée')).toBeInTheDocument();
  expect(screen.getByText('avant le début')).toBeInTheDocument();
  expect(screen.getByText(/s'allumera tout seul/)).toBeInTheDocument();
});

it('un résultat qui tombe entre deux lectures est RÉVÉLÉ, jamais au premier chargement', async () => {
  jest.useFakeTimers();
  try {
    const before = publicDraw();
    const after = publicDraw();
    after.matches[0] = { ...after.matches[0], winner: 2, sets: [[4, 6], [6, 3], [8, 10]] };
    (api.getTournamentDraw as jest.Mock).mockResolvedValueOnce(before).mockResolvedValue(after);
    mount();
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByTestId('tv-reveal')).not.toBeInTheDocument();
    await act(async () => { jest.advanceTimersByTime(15_500); });
    await act(async () => { await Promise.resolve(); });
    const reveal = screen.getByTestId('tv-reveal');
    expect(reveal).toHaveTextContent('Résultat');
    // la tête de série 1 tombe devant la 4 : c'est une surprise, et l'écran le dit
    expect(reveal).toHaveTextContent('la tête de série 1 tombe');
    await act(async () => { jest.advanceTimersByTime(9_500); });
    expect(screen.queryByTestId('tv-reveal')).not.toBeInTheDocument();
  } finally {
    jest.useRealTimers();
  }
});

it('passer du jour à la nuit ne rend pas au fil les bordures qu’il efface', async () => {
  const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    (api.getTournamentDraw as jest.Mock).mockResolvedValue(publicDraw());
    mount();
    expect(await screen.findByText('Le fil')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /mode|thème|clair|sombre|nuit|jour/i }));
    expect(spy.mock.calls.filter(([m]) => String(m).includes('style property'))).toEqual([]);
  } finally { spy.mockRestore(); }
});
