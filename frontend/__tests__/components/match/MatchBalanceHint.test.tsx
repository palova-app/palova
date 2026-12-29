import { render, screen } from '@testing-library/react';
import { MatchBalanceHint } from '@/components/match/MatchBalanceHint';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import type { BalancePlayer } from '@/lib/match/matchBalance';

function renderIt(players: BalancePlayer[], viewerLevel: number | null, viewerSide: 'LEFT' | 'RIGHT' | 'BOTH' | null = null, levelSystemEnabled = true) {
  return render(
    <ThemeProvider>
      <MatchBalanceHint players={players} capacity={4} viewerLevel={viewerLevel} viewerSide={viewerSide} levelSystemEnabled={levelSystemEnabled} />
    </ThemeProvider>,
  );
}

describe('MatchBalanceHint', () => {
  it('ne rend rien si le calcul renvoie null', () => {
    const { container } = renderIt([], null);
    expect(container).toBeEmptyDOMElement();
  });

  it('affiche la phrase principale et la mention de côté quand elles s’appliquent', () => {
    const players: BalancePlayer[] = [
      { team: 1, slot: 1, level: 4 }, { team: 2, slot: 0, level: 4 }, { team: 2, slot: 1, level: 4 },
    ];
    renderIt(players, 4, 'LEFT');
    expect(screen.getByText(/Avec toi, ça reste serré\./)).toBeInTheDocument();
    expect(screen.getByText(/la place libre est à gauche, ton côté\./)).toBeInTheDocument();
  });

  it('ne rend rien si le club a désactivé le système de niveau, même avec un résultat calculable (§4.3 cas 1)', () => {
    const players: BalancePlayer[] = [
      { team: 1, slot: 1, level: 4 }, { team: 2, slot: 0, level: 4 }, { team: 2, slot: 1, level: 4 },
    ];
    const { container } = renderIt(players, 4, 'LEFT', false);
    expect(container).toBeEmptyDOMElement();
  });

  it('affiche la mention « plus haut niveau du terrain » quand le lecteur domine nettement', () => {
    const players: BalancePlayer[] = [
      { team: 1, slot: 1, level: 3 }, { team: 2, slot: 0, level: 3.5 }, { team: 2, slot: 1, level: 2 },
    ];
    renderIt(players, 8, null);
    expect(screen.getByText(/Tu seras le plus haut niveau du terrain\./)).toBeInTheDocument();
    expect(screen.queryByText(/ton côté\./)).not.toBeInTheDocument();
  });

  it('n’affiche que la phrase principale quand ni le côté ni le niveau ne se distinguent', () => {
    const players: BalancePlayer[] = [
      { team: 1, slot: 1, level: 4.2 }, { team: 2, slot: 0, level: 4.0 }, { team: 2, slot: 1, level: 4.0 },
    ];
    renderIt(players, 4.0, null);
    expect(screen.getByText(/Avec toi, ça reste serré\./)).toBeInTheDocument();
    expect(screen.queryByText(/ton côté\./)).not.toBeInTheDocument();
    expect(screen.queryByText(/Tu seras le plus haut niveau du terrain\./)).not.toBeInTheDocument();
  });
});
