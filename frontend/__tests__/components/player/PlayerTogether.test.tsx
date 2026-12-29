import { render, screen } from '@testing-library/react';
import { PlayerTogether } from '@/components/player/PlayerTogether';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';

function renderIt(together: Parameters<typeof PlayerTogether>[0]['together']) {
  return render(<ThemeProvider><PlayerTogether together={together} /></ThemeProvider>);
}

describe('PlayerTogether', () => {
  it('ne rend rien si together est null', () => {
    const { container } = renderIt(null);
    expect(container).toBeEmptyDOMElement();
  });

  it('affiche le bilan ensemble/contre et le dernier match ensemble', () => {
    renderIt({
      togetherPlayed: 3, togetherWins: 2,
      againstPlayed: 5, viewerWinsAgainst: 2, targetWinsAgainst: 3,
      lastTogetherMatch: { playedAt: '2026-07-28T10:00:00Z', sets: [[6, 4], [6, 2]], viewerTeam: 1 },
    });
    expect(screen.getByText(/3 matchs ensemble/)).toBeInTheDocument();
    expect(screen.getByText(/2 gagnés/)).toBeInTheDocument();
    expect(screen.getByText(/5 fois adversaires/)).toBeInTheDocument();
    expect(screen.getByText(/il mène 3-2/)).toBeInTheDocument();
  });

  it('ne montre « il mène X-Y » que si le décompte n’est pas à égalité', () => {
    renderIt({
      togetherPlayed: 0, togetherWins: 0,
      againstPlayed: 2, viewerWinsAgainst: 1, targetWinsAgainst: 1,
      lastTogetherMatch: null,
    });
    expect(screen.queryByText(/mène/)).not.toBeInTheDocument();
    expect(screen.getByText(/2 fois adversaires/)).toBeInTheDocument();
  });

  it('togetherPlayed seul, jamais adversaires : pas de mention « fois adversaires »', () => {
    renderIt({
      togetherPlayed: 4, togetherWins: 3,
      againstPlayed: 0, viewerWinsAgainst: 0, targetWinsAgainst: 0,
      lastTogetherMatch: null,
    });
    expect(screen.getByText(/4 matchs ensemble/)).toBeInTheDocument();
    expect(screen.queryByText(/fois adversaires/)).not.toBeInTheDocument();
  });
});
