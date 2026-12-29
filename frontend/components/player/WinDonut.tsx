'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';

// Anneau victoires / défaites — le repère visuel qu'on lit avant de lire un chiffre.
//
// ⚠️ La piste EST la part des défaites (coral en fond), l'arc la part des victoires : il n'y a
// donc pas de « fond neutre » à ajouter, et 100 % de victoires efface la piste de lui-même.
// Un anneau à deux segments explicites laisserait, à 0 défaite, un liseré coral de 2 px que
// rien ne justifie.
//
// SVG carré, sans déformation : les cercles restent des cercles (contrairement à `LevelCurve`,
// étirée en largeur — d'où sa pastille en HTML).

const SIZE = 116;
const STROKE = 11;
const R = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * R;

export function WinDonut({ wins, losses }: { wins: number; losses: number }) {
  const { th } = useTheme();
  const total = wins + losses;
  if (total === 0) return null;
  const rate = Math.round((wins / total) * 100);

  return (
    <div style={{ position: 'relative', width: SIZE, height: SIZE, flexShrink: 0 }}>
      <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true" style={{ display: 'block' }}>
        <circle
          cx={SIZE / 2} cy={SIZE / 2} r={R}
          fill="none" stroke={ACCENTS.coral} strokeOpacity={0.34} strokeWidth={STROKE}
        />
        <circle
          cx={SIZE / 2} cy={SIZE / 2} r={R}
          fill="none" stroke={ACCENTS.emerald} strokeWidth={STROKE} strokeLinecap="round"
          strokeDasharray={`${((wins / total) * CIRCUMFERENCE).toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}`}
          transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
        />
      </svg>
      <div style={{
        position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', gap: 1,
      }}>
        <span style={{ fontFamily: th.fontUI, fontSize: 27, fontWeight: 800, color: th.text, lineHeight: 1 }}>
          {rate}<span style={{ fontSize: 15, fontWeight: 700 }}> %</span>
        </span>
        <span style={{ fontFamily: th.fontUI, fontSize: 10.5, fontWeight: 600, letterSpacing: 0.3, textTransform: 'uppercase', color: th.textMute }}>
          victoires
        </span>
      </div>
    </div>
  );
}
