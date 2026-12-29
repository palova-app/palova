/**
 * Tests — DrawJourneyCard (Task 18, fiche « parcours » publique)
 * Recherche d'une paire, parcours tour par tour, prochain adversaire résolu ou en attente,
 * remontée du choix au parent (surlignage du tableau).
 */
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { DrawJourneyCard } from '../../../components/tournament/DrawJourneyCard';
import type { PublicDrawMatch } from '../../../lib/api';

// Fixture : deux demi-finales (m1 jouée, m2 pas encore) alimentant une finale (m3) —
// même propagation que le service (`teamARegistrationId` recopié dès qu'un match est gagné,
// cf. tournamentDraw.service.ts). Alice/Anna a donc déjà sa place en finale (teamA de m3),
// l'autre demi-finaliste reste « à déterminer ».
const matches: PublicDrawMatch[] = [
  {
    id: 'm1', round: 1, position: 1, label: 'Tour 1', bracketFrom: 1, bracketTo: 4,
    teamA: { players: ['Alice A', 'Anna B'], seed: 1 },
    teamB: { players: ['Dan D', 'Dave E'], seed: 4 },
    teamABye: false, teamBBye: false, sets: [[6, 3], [6, 4]], winner: 1, forfeitTeam: null, walkover: false,
    winnerRank: null, loserRank: null, startedAt: null, courtLabel: null,
    winnerToMatchId: 'm3', winnerToSlot: 1, loserToMatchId: null, loserToSlot: null,
  },
  {
    id: 'm2', round: 1, position: 2, label: 'Tour 1', bracketFrom: 1, bracketTo: 4,
    teamA: { players: ['Léa L', 'Élise M'], seed: 2 },
    teamB: { players: ['Marc N', 'Nina O'], seed: 3 },
    teamABye: false, teamBBye: false, sets: null, winner: null, forfeitTeam: null, walkover: false,
    winnerRank: null, loserRank: null, startedAt: null, courtLabel: null,
    winnerToMatchId: 'm3', winnerToSlot: 2, loserToMatchId: null, loserToSlot: null,
  },
  {
    id: 'm3', round: 2, position: 1, label: 'Finale', bracketFrom: 1, bracketTo: 2,
    teamA: { players: ['Alice A', 'Anna B'], seed: 1 },
    teamB: null,
    teamABye: false, teamBBye: false, sets: null, winner: null, forfeitTeam: null, walkover: false,
    winnerRank: 1, loserRank: 2, startedAt: null, courtLabel: null,
    winnerToMatchId: null, winnerToSlot: null, loserToMatchId: null, loserToSlot: null,
  },
];

// Fixture : une paire battue en 2 sets — couvre la branche « battu par » (jamais testée
// jusqu'ici : la fixture ci-dessus ne fait perdre personne au tour 1).
const lostMatches: PublicDrawMatch[] = [
  {
    id: 'lm1', round: 1, position: 1, label: 'Tour 1', bracketFrom: 1, bracketTo: 4,
    teamA: { players: ['Alice A', 'Anna B'], seed: 1 },
    teamB: { players: ['Dan D', 'Dave E'], seed: 4 },
    teamABye: false, teamBBye: false, sets: [[3, 6], [4, 6]], winner: 2, forfeitTeam: null, walkover: false,
    winnerRank: null, loserRank: null, startedAt: null, courtLabel: null,
    winnerToMatchId: null, winnerToSlot: null, loserToMatchId: null, loserToSlot: null,
  },
];

// Fixture : un match lancé (startedAt renseigné, pas encore de vainqueur) — couvre la
// branche LIVE (chrono + terrain), cf. journeyFor : state = 'LIVE' dès que startedAt !== null.
const liveMatches: PublicDrawMatch[] = [
  {
    id: 'lv1', round: 1, position: 1, label: 'Tour 1', bracketFrom: 1, bracketTo: 4,
    teamA: { players: ['Alice A', 'Anna B'], seed: 1 },
    teamB: { players: ['Dan D', 'Dave E'], seed: 4 },
    teamABye: false, teamBBye: false, sets: null, winner: null, forfeitTeam: null, walkover: false,
    winnerRank: null, loserRank: null, startedAt: '2026-07-29T11:37:00.000Z', courtLabel: 'Court 2',
    winnerToMatchId: null, winnerToSlot: null, loserToMatchId: null, loserToSlot: null,
  },
];

const mount = (onFocusTeam?: (key: string | null) => void, customMatches: PublicDrawMatch[] = matches) =>
  render(
    <ThemeProvider>
      <DrawJourneyCard matches={customMatches} onFocusTeam={onFocusTeam} />
    </ThemeProvider>,
  );

const search = () => screen.getByLabelText('Chercher un joueur');

it('2 caractères ou plus font apparaître une suggestion (insensible aux accents)', () => {
  mount();
  fireEvent.change(search(), { target: { value: 'lea' } }); // "Léa" sans accent
  expect(screen.getByText('Léa L / Élise M')).toBeInTheDocument();
  // les autres paires ne matchent pas
  expect(screen.queryByText('Alice A / Anna B')).not.toBeInTheDocument();
});

it('moins de 2 caractères → aucune suggestion', () => {
  mount();
  fireEvent.change(search(), { target: { value: 'a' } });
  expect(screen.queryByText('Léa L / Élise M')).not.toBeInTheDocument();
});

it('sélectionner une suggestion affiche le parcours tour par tour de la paire', () => {
  mount();
  fireEvent.change(search(), { target: { value: 'alice' } });
  fireEvent.click(screen.getByText('Alice A / Anna B'));

  expect(screen.getByRole('heading', { name: 'Alice A / Anna B' })).toBeInTheDocument();
  expect(screen.getByText('Tour 1')).toBeInTheDocument();
  expect(screen.getByText('Finale')).toBeInTheDocument();
});

it('un tour gagné affiche « déf. <adversaire> » avec le score', () => {
  mount();
  fireEvent.change(search(), { target: { value: 'alice' } });
  fireEvent.click(screen.getByText('Alice A / Anna B'));

  const won = screen.getByText('déf.');
  expect(won.closest('div')?.textContent).toContain('Dan D / Dave E');
  expect(won.closest('div')?.textContent).toContain('6-3 · 6-4');
});

it("un tour à l'adversaire pas encore connu affiche « le vainqueur de X vs Y »", () => {
  mount();
  fireEvent.change(search(), { target: { value: 'alice' } });
  fireEvent.click(screen.getByText('Alice A / Anna B'));

  const pending = screen.getByText(/le vainqueur de/);
  expect(pending.textContent).toContain('Léa L / Élise M');
  expect(pending.textContent).toContain('Marc N / Nina O');
});

it('un tour perdu affiche « battu par <adversaire> » avec le score', () => {
  mount(undefined, lostMatches);
  fireEvent.change(search(), { target: { value: 'alice' } });
  fireEvent.click(screen.getByText('Alice A / Anna B'));

  const lost = screen.getByText('battu par');
  expect(lost.closest('div')?.textContent).toContain('Dan D / Dave E');
  expect(lost.closest('div')?.textContent).toContain('3-6 · 4-6');
});

it('un tour en cours (LIVE) affiche le chrono écoulé et le terrain', () => {
  jest.useFakeTimers();
  try {
    jest.setSystemTime(new Date('2026-07-29T12:00:00.000Z'));
    mount(undefined, liveMatches);
    fireEvent.change(search(), { target: { value: 'alice' } });
    fireEvent.click(screen.getByText('Alice A / Anna B'));

    expect(screen.getByText('En cours')).toBeInTheDocument();
    expect(screen.getByText(/23 min/)).toBeInTheDocument();
    expect(screen.getByText('Court 2', { exact: false })).toBeInTheDocument();
  } finally {
    jest.useRealTimers();
  }
});

it('sélectionner remonte la clé au parent, effacer remonte null', () => {
  const onFocusTeam = jest.fn();
  mount(onFocusTeam);
  fireEvent.change(search(), { target: { value: 'alice' } });
  fireEvent.click(screen.getByText('Alice A / Anna B'));
  expect(onFocusTeam).toHaveBeenCalledWith('Alice A / Anna B');

  fireEvent.click(screen.getByLabelText('Effacer la sélection'));
  expect(onFocusTeam).toHaveBeenLastCalledWith(null);
  expect(screen.queryByRole('heading', { name: 'Alice A / Anna B' })).not.toBeInTheDocument();
});
