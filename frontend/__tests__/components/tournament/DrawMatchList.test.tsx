import { render, screen, fireEvent } from '@testing-library/react';
import { DrawMatchList } from '@/components/tournament/DrawMatchList';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import type { DrawMatch } from '@/lib/api';

const match = (o: Partial<DrawMatch> = {}): DrawMatch => ({
  id: 'm', round: 1, position: 1, label: 'Tour 1', bracketFrom: 1, bracketTo: 8,
  teamA: null, teamB: null, teamABye: false, teamBBye: false,
  sets: null, winner: null, forfeitTeam: null, walkover: false,
  winnerRank: null, loserRank: null, playedAt: null, startedAt: null, courtLabel: null,
  winnerToMatchId: null, winnerToSlot: null, loserToMatchId: null, loserToSlot: null,
  ...o,
});
const pair = (a: string, b: string) => ({ regId: `${a}${b}`, seed: null, players: [a, b] as [string, string] });

// Tableau Monrad complet à 8 binômes — même topologie que `tournamentDraw.test.ts` : tour 1
// (4 matchs), tour 2 (2 bandes), tour 3 (4 finales de bande).
const MATCHES: DrawMatch[] = [
  match({ id: 'r1m1', position: 1, teamA: pair('Ana', 'Bea'), teamB: pair('Cal', 'Dan'), winner: 1, sets: [[6, 3]], courtLabel: 'Court 2', winnerToMatchId: 'mA', winnerToSlot: 1, loserToMatchId: 'mC', loserToSlot: 1 }),
  match({ id: 'r1m2', position: 2, teamA: pair('Eve', 'Fay'), teamB: pair('Gus', 'Hal'), winnerToMatchId: 'mA', winnerToSlot: 2, loserToMatchId: 'mC', loserToSlot: 2 }),
  match({ id: 'r1m3', position: 3, winnerToMatchId: 'mB', winnerToSlot: 1, loserToMatchId: 'mD', loserToSlot: 1 }),
  match({ id: 'r1m4', position: 4, winnerToMatchId: 'mB', winnerToSlot: 2, loserToMatchId: 'mD', loserToSlot: 2 }),
  match({ id: 'mA', round: 2, position: 1, label: 'Places 1-4', bracketFrom: 1, bracketTo: 4, teamA: pair('Ana', 'Bea'), winnerToMatchId: 'fin', winnerToSlot: 1, loserToMatchId: 'p34', loserToSlot: 1 }),
  match({ id: 'mB', round: 2, position: 2, label: 'Places 1-4', bracketFrom: 1, bracketTo: 4, winnerToMatchId: 'fin', winnerToSlot: 2, loserToMatchId: 'p34', loserToSlot: 2 }),
  match({ id: 'mC', round: 2, position: 3, label: 'Places 5-8', bracketFrom: 5, bracketTo: 8, teamA: pair('Ivy', 'Joe'), winnerToMatchId: 'p56', winnerToSlot: 1, loserToMatchId: 'p78', loserToSlot: 1 }),
  match({ id: 'mD', round: 2, position: 4, label: 'Places 5-8', bracketFrom: 5, bracketTo: 8, winnerToMatchId: 'p56', winnerToSlot: 2, loserToMatchId: 'p78', loserToSlot: 2 }),
  match({ id: 'fin', round: 3, position: 1, label: 'Finale', bracketFrom: 1, bracketTo: 2, winnerRank: 1 }),
  match({ id: 'p34', round: 3, position: 2, label: 'Places 3-4', bracketFrom: 3, bracketTo: 4 }),
  match({ id: 'p56', round: 3, position: 3, label: 'Places 5-6', bracketFrom: 5, bracketTo: 6, teamA: pair('Ivy', 'Joe') }),
  match({ id: 'p78', round: 3, position: 4, label: 'Places 7-8', bracketFrom: 7, bracketTo: 8 }),
];

const mount = (teamCount?: number) =>
  render(
    <ThemeProvider>
      <DrawMatchList matches={MATCHES} teamCount={teamCount} now={new Date('2026-09-20T10:00:00Z')} />
    </ThemeProvider>,
  );

describe('DrawMatchList', () => {
  it('ouvre sur le tableau principal, premier tour, et compte ses matchs', () => {
    mount();
    expect(screen.getByRole('button', { name: 'Principal' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('4 matchs')).toBeInTheDocument();
    expect(screen.getByText('Ana / Bea')).toBeInTheDocument();
  });

  it('change de tour sans changer de bloc', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Places 1-4' }));
    // Le tour 2 du tableau principal : deux matchs, pas ceux du tour 1.
    expect(screen.getByText('2 matchs')).toBeInTheDocument();
    expect(screen.queryByText('Eve / Fay')).not.toBeInTheDocument();
  });

  it('nomme un bloc de classement par ce qu’il DÉCIDE, pas par ce qu’il accueille', () => {
    // ⚠️ Les blocs « entrée 5 à 8 » et « entrée 7 à 8 » coexistent : deux pastilles « 5 · 8 »
    // et « 7 · 8 » seraient illisibles. On prend les places de la FINALE du bloc.
    mount();
    expect(screen.getByRole('button', { name: '5 · 6' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '7 · 8' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '5 · 8' })).not.toBeInTheDocument();
  });

  it('revient au premier tour en changeant de bloc', () => {
    // Sinon on garde l'index du tour précédent et on atterrit au milieu d'un bloc plus court.
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Finale' }));
    fireEvent.click(screen.getByRole('button', { name: '5 · 6' }));
    expect(screen.getByText('Ivy / Joe')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Places 5-8' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('annonce le terrain d’un match JOUÉ — c’est la question du jour J', () => {
    mount();
    // Bas de casse depuis la refonte « la feuille » : c'est une mention, pas une étiquette.
    expect(screen.getByText(/terminé · Court 2/)).toBeInTheDocument();
  });

  it('écarte les places que personne ne peut atteindre', () => {
    // 6 binômes dans un tableau de 8 : le bloc 7-8 n'existe pas.
    mount(6);
    expect(screen.queryByRole('button', { name: '7 · 8' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '5 · 6' })).toBeInTheDocument();
  });

  it('ne montre pas de sélecteur de bloc quand il n’y en a qu’un', () => {
    render(
      <ThemeProvider>
        <DrawMatchList matches={[match({ id: 'seul', label: 'Finale', winnerRank: 1 })]}
          now={new Date('2026-09-20T10:00:00Z')} />
      </ThemeProvider>,
    );
    expect(screen.queryByRole('group', { name: 'Bloc du tableau' })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Tour' })).toBeInTheDocument();
  });
});
