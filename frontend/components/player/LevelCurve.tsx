'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import type { LevelPoint } from '@/lib/level/playerStats';
import { levelTrend } from '@/lib/level/playerStats';

// Courbe de progression pleine largeur — remplace la vignette `Sparkline` de 120 px sur la
// fiche d'un joueur, où elle flottait sans échelle ni dates (on voyait « ça monte » sans
// jamais savoir de combien, ni depuis quand).
//
// ⚠️ **Géométrie en viewBox déformée + `vector-effect="non-scaling-stroke"`.** Le SVG est
// tracé dans un repère fixe (600×`H`) puis étiré à la largeur du parent par
// `preserveAspectRatio="none"` : c'est ce qui permet une courbe fluide sans mesurer le DOM
// (ni ResizeObserver, ni état de layout). L'effet de bord est que l'étirement déformerait
// aussi les traits et les cercles — d'où `non-scaling-stroke` sur les lignes, et **aucun
// cercle en SVG** : le point terminal est une pastille HTML positionnée en pourcentage, seule
// façon de le garder rond à toutes les largeurs.

const H = 132;          // hauteur du tracé, en unités de viewBox ET en pixels réels (scaleY = 1)
const W = 600;          // largeur de référence du repère
const PAD_Y = 16;       // marge verticale, pour que les extrema ne touchent pas les bords

function formatMonth(iso: string): string {
  return new Date(iso).toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' });
}

export function LevelCurve({ points }: { points: LevelPoint[] }) {
  const { th } = useTheme();

  // Sous deux points il n'y a pas de courbe — et une ligne plate mentirait sur une
  // progression qu'on n'a pas encore mesurée. Le bloc s'efface entièrement.
  if (points.length < 2) return null;

  const sorted = points.slice().sort((a, b) => Date.parse(a.playedAt) - Date.parse(b.playedAt));
  const lv = sorted.map((p) => p.level);
  const min = Math.min(...lv);
  const max = Math.max(...lv);
  const span = max - min || 1;
  const x = (i: number) => (i * W) / (sorted.length - 1);
  const y = (v: number) => H - PAD_Y - ((v - min) / span) * (H - 2 * PAD_Y);

  const line = lv.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const area = `0,${H} ${line} ${W},${H}`;
  const last = lv[lv.length - 1];
  const trend = levelTrend(sorted);
  const gradientId = 'level-curve-fill';

  const axis: React.CSSProperties = {
    fontFamily: th.fontUI, fontSize: 11.5, color: th.textFaint, whiteSpace: 'nowrap',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 }}>
        <span style={{ fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, letterSpacing: 0.4, textTransform: 'uppercase', color: th.textMute }}>
          Progression
        </span>
        {trend != null && trend !== 0 && (
          <span style={{
            fontFamily: th.fontUI, fontSize: 12, fontWeight: 700, borderRadius: 999, padding: '3px 10px',
            background: trend > 0 ? `${ACCENTS.emerald}22` : `${ACCENTS.coral}22`,
            color: trend > 0 ? ACCENTS.emerald : ACCENTS.coral,
          }}>
            {trend > 0 ? `▲ +${trend.toFixed(1)}` : `▼ ${trend.toFixed(1)}`} sur 30 j
          </span>
        )}
      </div>

      <div style={{ position: 'relative', width: '100%', height: H }}>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          aria-hidden="true"
          style={{ display: 'block', width: '100%', height: H, overflow: 'visible' }}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={th.accent} stopOpacity={0.26} />
              <stop offset="100%" stopColor={th.accent} stopOpacity={0} />
            </linearGradient>
          </defs>
          {/* Repères du plancher et du plafond de la période — ce sont eux qui donnent
              l'échelle, sans lesquels « ça monte » ne veut rien dire. */}
          <line x1="0" y1={y(max)} x2={W} y2={y(max)} stroke={th.line} strokeWidth={1} strokeDasharray="4 5" vectorEffect="non-scaling-stroke" />
          <line x1="0" y1={y(min)} x2={W} y2={y(min)} stroke={th.line} strokeWidth={1} strokeDasharray="4 5" vectorEffect="non-scaling-stroke" />
          <polygon points={area} fill={`url(#${gradientId})`} />
          <polyline
            points={line}
            fill="none"
            stroke={th.accent}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        {/* Extrema, posés en HTML : dans le SVG étiré, le texte serait déformé lui aussi. */}
        <span style={{ ...axis, position: 'absolute', right: 0, top: y(max) - 15 }}>{max.toFixed(1)}</span>
        <span style={{ ...axis, position: 'absolute', right: 0, top: y(min) + 3 }}>{min.toFixed(1)}</span>

        {/* Point terminal — pastille HTML pour rester ronde quelle que soit la largeur. */}
        <span
          aria-hidden="true"
          style={{
            position: 'absolute', left: '100%', top: y(last), transform: 'translate(-50%, -50%)',
            width: 11, height: 11, borderRadius: '50%', background: th.accent,
            boxShadow: `0 0 0 3px ${th.surface}`,
          }}
        />
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <span style={axis}>{formatMonth(sorted[0].playedAt)}</span>
        <span style={axis}>{sorted.length} matchs classés</span>
        <span style={axis}>{formatMonth(sorted[sorted.length - 1].playedAt)}</span>
      </div>
    </div>
  );
}
