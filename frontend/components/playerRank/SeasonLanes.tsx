'use client';
import { useEffect, useState } from 'react';
import type { DeclaredRank, RatingPoint } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { bothSides, season, type SeasonPoint } from '@/lib/tournament/declaredRank';
import { fftMonthLabel, fftRankLabel } from '@/lib/tournament/fftRanking';

const W = 600, H = 96, PAD = 10;
const level = (v: number) => v.toFixed(1).replace('.', ',');

/** Ma saison : niveau Palova et rang FFT l'un sous l'autre, sur les mêmes mois.
 *  ⚠️ Deux échelles, donc deux pistes : jamais les deux courbes dans le même cadre, leur
 *  croisement ne voudrait rien dire. */
export function SeasonLanes({ ranks, points }: { ranks: DeclaredRank[]; points: RatingPoint[] }) {
  const { th } = useTheme();
  // Horloge posée après le rendu : lue pendant, elle donnerait un écart d'hydratation.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { const t = setTimeout(() => setNow(new Date()), 0); return () => clearTimeout(t); }, []);
  if (!now) return null;
  const s = season(ranks, points, now);
  const sentence = bothSides(ranks, points);
  const small = { fontFamily: th.fontUI, fontSize: 13, color: th.textMute } as const;
  const first = [...s.rank, ...s.level].sort((a, b) => a.x - b.x)[0];

  const lane = (title: string, pts: SeasonPoint[], show: (v: number) => string, wait: string) => {
    const end = pts[pts.length - 1];
    const xy = pts.map((p) => [PAD + p.x * W, PAD + p.y * H] as const);
    return (
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
          <span style={{ fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 600, color: th.text }}>{title}</span>
          {pts.length > 1 && (
            <span style={{ ...small, fontVariantNumeric: 'tabular-nums' }}>
              de {show(pts[0].value)} à <strong style={{ color: th.text }}>{show(end.value)}</strong>
            </span>
          )}
        </div>
        {pts.length > 1 ? (
          <svg viewBox={`0 0 ${W + PAD * 2} ${H + PAD * 2}`} role="img" style={{ display: 'block', width: '100%', height: 'auto', marginTop: 6 }}
            aria-label={`${title} : ${show(pts[0].value)} en ${fftMonthLabel(pts[0].iso.slice(0, 7))}, ${show(end.value)} en ${fftMonthLabel(end.iso.slice(0, 7))}`}>
            <path d={`M${PAD} ${H + PAD * 2 - 1}H${W + PAD}`} stroke={th.line} strokeWidth={1.5} />
            <polyline points={xy.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ')} fill="none"
              stroke={th.accentInk} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
            <circle cx={xy[xy.length - 1][0]} cy={xy[xy.length - 1][1]} r={6} fill={th.accentInk} />
          </svg>
        ) : <p style={{ ...small, margin: '4px 0 0', lineHeight: 1.5 }}>{wait}</p>}
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {sentence && <p style={{ fontFamily: th.fontDisplay, fontSize: 19, fontWeight: 600, letterSpacing: -0.3, color: th.text, margin: 0, lineHeight: 1.3 }}>{sentence}</p>}
      {lane('Niveau Palova', s.level, level, 'Votre courbe commence avec vos matchs classés enregistrés dans Palova.')}
      {lane('Rang FFT', s.rank, fftRankLabel, 'Saisissez deux mois pour tracer votre courbe.')}
      {first && (s.rank.length > 1 || s.level.length > 1) && (
        <div style={{ ...small, display: 'flex', justifyContent: 'space-between', marginTop: -10 }}>
          <span>{fftMonthLabel(first.iso.slice(0, 7))}</span><span>aujourd’hui</span>
        </div>
      )}
    </div>
  );
}
