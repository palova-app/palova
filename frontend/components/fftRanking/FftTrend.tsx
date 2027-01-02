'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { fftMonthLabel, fftRankLabel, fftTrendPoints } from '@/lib/tournament/fftRanking';

const W = 84, H = 20, PAD = 3;

/** Le rang mois par mois : une courbe qui monte est une progression. */
export function FftTrend({ history }: { history: { month: string; rank: number }[] }) {
  const { th } = useTheme();
  const pts = fftTrendPoints(history.map((h) => h.rank), W, H);
  if (pts.length === 0) return <span style={{ color: th.textFaint }}>—</span>;
  const first = history[0], last = history[history.length - 1];
  const color = last.rank < first.rank ? th.successInk : last.rank > first.rank ? th.danger : th.textMute;
  const [x, y] = pts[pts.length - 1];
  return (
    <svg width={W + PAD * 2} height={H + PAD * 2} role="img" style={{ display: 'block' }}
      aria-label={`${fftRankLabel(first.rank)} en ${fftMonthLabel(first.month)}, ${fftRankLabel(last.rank)} en ${fftMonthLabel(last.month)}`}>
      <g transform={`translate(${PAD} ${PAD})`}>
        <polyline points={pts.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ')} fill="none"
          stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={x} cy={y} r={2.8} fill={color} />
      </g>
    </svg>
  );
}
