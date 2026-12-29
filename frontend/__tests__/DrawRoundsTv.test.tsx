import { render, screen } from '@testing-library/react';
import { DrawRounds } from '@/components/tournament/DrawRounds';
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

// Un tour 1 comme celui d'un tableau de 12 : deux vrais matchs, deux paires exemptées.
const MATCHES: DrawMatch[] = [
  match({ id: 'a', position: 1, teamA: pair('Ana', 'Bea'), teamB: pair('Cal', 'Dan'), winner: 1, sets: [[6, 3]] }),
  match({ id: 'b', position: 2, teamA: pair('Eve', 'Fay'), teamB: pair('Gus', 'Hal') }),
  match({ id: 'x', position: 3, teamA: pair('Ivy', 'Joe'), teamBBye: true }),
  match({ id: 'y', position: 4, teamA: pair('Kim', 'Léo'), teamBBye: true }),
];

const mount = () =>
  render(
    <ThemeProvider>
      <DrawRounds matches={MATCHES} rounds={3} big highlightRound={1} />
    </ThemeProvider>,
  );

describe('l’écran de salle, vue d’un tour', () => {
  it('regroupe les exemptions sur UNE ligne au lieu d’une carte chacune', () => {
    /**
     * ⚠️ Au premier tour d'un tableau de 12, quatre paires sont exemptées : en cartes pleine
     * taille, la moitié de la télé annonçait « Exempt » à la place des matchs qui se jouent.
     */
    mount();
    // ⚠️ Le libellé est passé en bas de casse avec la refonte « la feuille » (2026-09-21) :
    // plus aucune étiquette en capitales tracées dans la section, et les noms se séparent par
    // une virgule — c'est une phrase, plus une liste de jetons.
    expect(screen.getByText(/exempts ce tour/)).toBeInTheDocument();
    expect(screen.getByText(/Ivy \/ Joe, Kim \/ Léo/)).toBeInTheDocument();
  });

  it('n’en perd aucune : les exemptés sont NOMMÉS, pas juste comptés', () => {
    // Qui ne joue pas ce tour reste une information — elle change juste de format.
    mount();
    const strip = screen.getByText(/Ivy \/ Joe, Kim \/ Léo/);
    expect(strip.textContent).toContain('Ivy / Joe');
    expect(strip.textContent).toContain('Kim / Léo');
  });

  it('garde les vrais matchs en cartes', () => {
    mount();
    expect(screen.getByText('Ana / Bea')).toBeInTheDocument();
    expect(screen.getByText('Eve / Fay')).toBeInTheDocument();
  });

  it('ne pose pas de bande quand personne n’est exempté', () => {
    // Garde non-vacante : sans elle, le test précédent ne prouverait pas que la bande est
    // conditionnelle.
    render(
      <ThemeProvider>
        <DrawRounds matches={MATCHES.filter((m) => !m.teamBBye)} rounds={3} big highlightRound={1} />
      </ThemeProvider>,
    );
    expect(screen.queryByText(/Exemptés/)).not.toBeInTheDocument();
  });
});
