import { render, screen } from '@testing-library/react';
import { FftRankingBadge } from '../../../components/fftRanking/FftRankingBadge';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

const badge = { rank: 4512, league: 'OCCITANIE', tournaments: 6, evolution: '+12', month: '2026-08', publishedAt: '2026-08-04', publishedOfficial: true, exportedAt: '2026-08-07' };

describe('FftRankingBadge', () => {
  it('écrit le rang, la ligue, les tournois, l’évolution et la date', () => {
    render(<ThemeProvider><FftRankingBadge badge={badge} now={new Date('2026-08-20')} /></ThemeProvider>);
    expect(screen.getByText(/^4.512e au classement FFT$/)).toBeInTheDocument();
    expect(screen.getByText('OCCITANIE · 6 tournois · ↑ 12 places')).toBeInTheDocument();
    expect(screen.getByText('Classement d’août 2026 · publié le 4 août')).toBeInTheDocument();
  });
  it("n'affiche jamais les points", () => {
    const { container } = render(<ThemeProvider><FftRankingBadge badge={badge} now={new Date('2026-08-20')} /></ThemeProvider>);
    expect(container.textContent).not.toMatch(/points?/i);
  });
});
