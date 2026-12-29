import { render, screen } from '@testing-library/react';
import { DrawRanking } from '@/components/tournament/DrawRanking';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import type { DrawStatus } from '@/lib/api';

const ranking: {
  rank: number;
  players: [string, string];
  seed?: number | null;
  rankPoints?: [number | null, number | null];
}[] = [
  { rank: 1, players: ['Alice A', 'Anna B'] as [string, string] },
  { rank: 2, players: ['Bob B', 'Bill C'] as [string, string] },
  { rank: 3, players: ['Carl C', 'Cami D'] as [string, string] },
  { rank: 4, players: ['Dan D', 'Dave E'] as [string, string] },
];

const mount = (drawStatus: DrawStatus, r = ranking, big?: boolean) =>
  render(
    <ThemeProvider>
      <DrawRanking ranking={r} drawStatus={drawStatus} big={big} />
    </ThemeProvider>,
  );

/**
 * Le rang, et son titre en toutes lettres. « 1er » a disparu au profit de « Vainqueur » : sur
 * un palmarès fait pour être lu de loin, le mot est plus clair que l'ordinal.
 *
 * ⚠️ Ce n'est plus un disque dans une tuile depuis la refonte « la feuille » (2026-09-21) : les
 * trois premiers sont des LIGNES du classement, distinguées par la taille et par l'encre de leur
 * médaille — trois tuiles à dégradé, ombre colorée et coins de 20 étaient exactement le kit de
 * cartes que la refonte a retiré partout ailleurs.
 */
const medal = (n: string) => screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === n);

describe('DrawRanking', () => {
  it('ne rend rien si le classement est vide', () => {
    const { container } = mount('RUNNING', []);
    expect(container).toBeEmptyDOMElement();
  });

  it('RUNNING : « Classement provisoire », aucune tuile podium même avec des rangs 1-3', () => {
    mount('RUNNING');
    expect(screen.getByText('Classement provisoire')).toBeInTheDocument();
    expect(screen.queryByText('Classement final')).not.toBeInTheDocument();
    expect(screen.queryByText('Vainqueur')).toBeNull();
    // Les binômes restent visibles, dans la liste.
    expect(screen.getByText('Alice A / Anna B')).toBeInTheDocument();
    expect(screen.getByText('Dan D / Dave E')).toBeInTheDocument();
  });

  it('COMPLETED : « Classement final » + podium 3 tuiles pour les rangs 1-3', () => {
    mount('COMPLETED');
    expect(screen.getByText('Classement final')).toBeInTheDocument();
    expect(medal('1')).toBeInTheDocument();
    expect(medal('2')).toBeInTheDocument();
    expect(medal('3')).toBeInTheDocument();
    expect(screen.getByText('Vainqueur')).toBeInTheDocument();
    expect(screen.getByText('Finaliste')).toBeInTheDocument();
    expect(screen.getByText('Troisième')).toBeInTheDocument();
    expect(screen.getByText('Alice A / Anna B')).toBeInTheDocument();
    expect(screen.getByText('Bob B / Bill C')).toBeInTheDocument();
    expect(screen.getByText('Carl C / Cami D')).toBeInTheDocument();
  });

  it('COMPLETED : les rangs 4+ restent dans la liste, pas en tuile', () => {
    mount('COMPLETED');
    expect(screen.queryByText((_, el) => el?.tagName === 'DIV' && el.textContent === '4e')).toBeNull();
    const entry = screen.getByText('Dan D / Dave E');
    expect(entry.closest('li')).not.toBeNull();
  });

  it('cockpit : la tête de série et le classement de chaque joueur', () => {
    mount('COMPLETED', [
      { ...ranking[0], seed: 2, rankPoints: [1250, null] },
      { ...ranking[1], seed: null, rankPoints: [null, null] },
    ]);
    expect(screen.getByText('TS2')).toBeInTheDocument();
    expect(screen.getByText(/Vainqueur · Classement 1\s250 \/ —/)).toBeInTheDocument();
    // Aucun classement connu : on ne l'écrit pas, et aucune pastille TS sans série protégée.
    expect(screen.queryAllByText(/^TS/)).toHaveLength(1);
    expect(screen.getByText('Finaliste')).toBeInTheDocument();
  });
});
