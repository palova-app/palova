import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { DrawCeremony } from '@/components/tournament/draw/DrawCeremony';
import type { DrawMatch } from '@/lib/api';

const team = (regId: string, seed: number, a: string, b: string) => ({
  regId, seed, players: [a, b] as [string, string],
});

const base = (over: Partial<DrawMatch>): DrawMatch => ({
  id: 'm?', round: 1, position: 1, label: 'Tour 1', bracketFrom: 1, bracketTo: 8,
  teamA: null, teamB: null, teamABye: false, teamBBye: false,
  sets: null, winner: null, forfeitTeam: null, walkover: false,
  winnerRank: null, loserRank: null, playedAt: null, startedAt: null, courtLabel: null,
  winnerToMatchId: null, winnerToSlot: null, loserToMatchId: null, loserToSlot: null,
  ...over,
});

/**
 * Tableau de 8 : 6 paires, 2 exempts, 2 têtes de série protégées.
 * TS1 et TS2 sont posées ; 3 à 6 sont tirées au sort.
 */
const matches = (): DrawMatch[] => [
  base({ id: 'm1', position: 1, teamA: team('r1', 1, 'Ada A', 'Ana B'), teamB: null, teamBBye: true }),
  base({ id: 'm2', position: 2, teamA: team('r5', 5, 'Eve E', 'Eva F'), teamB: team('r4', 4, 'Dan D', 'Dia D') }),
  base({ id: 'm3', position: 3, teamA: team('r3', 3, 'Cal C', 'Cam C'), teamB: team('r6', 6, 'Fox F', 'Fay F') }),
  base({ id: 'm4', position: 4, teamA: team('r2', 2, 'Bob B', 'Bea B'), teamB: null, teamBBye: true }),
  base({ id: 'm5', round: 2, position: 1, label: 'Demies' }),
];

const mount = (seedCount = 2) => render(
  <ThemeProvider>
    <DrawCeremony matches={matches()} seedCount={seedCount} tournamentName="Open du club" onClose={jest.fn()} />
  </ThemeProvider>,
);

describe('la cérémonie de tirage', () => {
  it('pose les têtes de série dès le début — elles ne se tirent pas', () => {
    // ⚠️ Faire mine de tirer ce qui était décidé d'avance serait un mensonge à la salle.
    mount();
    expect(screen.getByText('Ada A / Ana B')).toBeInTheDocument();
    expect(screen.getByText('Bob B / Bea B')).toBeInTheDocument();
    expect(screen.getByText('TS1')).toBeInTheDocument();
    expect(screen.getByText('TS2')).toBeInTheDocument();
  });

  it('cache les paires à tirer, et les compte', () => {
    mount();
    expect(screen.queryByText('Cal C / Cam C')).not.toBeInTheDocument();
    expect(screen.queryByText('Eve E / Eva F')).not.toBeInTheDocument();
    // 4 paires non protégées (rangs 3 à 6).
    expect(screen.getByText('0 / 4')).toBeInTheDocument();
  });

  it('montre les exempts d’emblée — leur place est structurelle, pas tirée', () => {
    mount();
    expect(screen.getAllByText('Exempt')).toHaveLength(2);
  });

  it('révèle une paire à chaque « Paire suivante »', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Paire suivante' }));
    expect(screen.getByText('1 / 4')).toBeInTheDocument();
    // La première place tirée dans l'ordre du tableau est l'équipe A du match 2.
    expect(screen.getByText('Eve E / Eva F')).toBeInTheDocument();
    expect(screen.queryByText('Dan D / Dia D')).not.toBeInTheDocument();
  });

  it('avance aussi à la barre d’espace et à la flèche droite', () => {
    // Une cérémonie se pilote du fond de la salle, avec une télécommande.
    mount();
    fireEvent.keyDown(window, { key: ' ' });
    expect(screen.getByText('1 / 4')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByText('2 / 4')).toBeInTheDocument();
  });

  it('« Tout révéler » finit le tirage, et le bouton s’éteint', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Tout révéler' }));
    expect(screen.getByText('4 / 4')).toBeInTheDocument();
    expect(screen.getByText('Cal C / Cam C')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tirage terminé' })).toBeDisabled();
  });

  it('« Recommencer » remet tout sous le voile, sauf les têtes de série', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Tout révéler' }));
    fireEvent.click(screen.getByRole('button', { name: 'Recommencer' }));
    expect(screen.getByText('0 / 4')).toBeInTheDocument();
    expect(screen.queryByText('Cal C / Cam C')).not.toBeInTheDocument();
    expect(screen.getByText('Ada A / Ana B')).toBeInTheDocument();
  });

  it('ne dépasse jamais le nombre de paires à tirer', () => {
    mount();
    for (let i = 0; i < 10; i++) fireEvent.keyDown(window, { key: ' ' });
    expect(screen.getByText('4 / 4')).toBeInTheDocument();
  });

  it('zéro tête de série protégée : tout se tire', () => {
    mount(0);
    expect(screen.getByText('0 / 6')).toBeInTheDocument();
    expect(screen.queryByText('Ada A / Ana B')).not.toBeInTheDocument();
    expect(screen.queryByText('TS1')).not.toBeInTheDocument();
  });

  it('Échap referme la cérémonie', () => {
    const onClose = jest.fn();
    render(
      <ThemeProvider>
        <DrawCeremony matches={matches()} seedCount={2} tournamentName="Open" onClose={onClose} />
      </ThemeProvider>,
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});

describe('la lecture automatique', () => {
  // ⚠️ `afterEach` et pas une remise en fin de test : un test qui échoue ne rejoue pas sa
  // dernière ligne, et les faux timers fuiraient sur tout le fichier.
  afterEach(() => jest.useRealTimers());

  it('avance seule, puis s’arrête à la dernière paire', () => {
    jest.useFakeTimers();
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Lecture automatique' }));
    // ⚠️ Un tour d'horloge à la fois : chaque révélation REPROGRAMME le minuteur suivant, donc
    // avancer de 4 cadences d'un coup n'en déclenche qu'une — React doit rendre entre deux.
    for (let i = 0; i < 4; i++) act(() => { jest.advanceTimersByTime(2600); });
    expect(screen.getByText('4 / 4')).toBeInTheDocument();
    // Le bouton ne doit pas rester sur « pause » devant un écran qui ne bouge plus.
    expect(screen.getByRole('button', { name: 'Lecture automatique' })).toBeDisabled();
  });
});
