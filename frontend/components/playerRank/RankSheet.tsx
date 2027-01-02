'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import { cardStyle } from '@/components/clubhouse/SectionHeader';
import { placeLabel, type RankFigure, type RankLine } from '@/lib/tournament/declaredRank';

/**
 * Mes chiffres, puis mes places. Chaque place se lit sur une ligne de fond de court : la balle du
 * terrain y est d'autant plus à droite que je suis bien classé.
 */
export function RankSheet({ figures, lines }: { figures: RankFigure[]; lines: RankLine[] }) {
  const { th } = useTheme();
  if (figures.length === 0 && lines.length === 0) return null;
  const small = { fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute, lineHeight: 1.35 } as const;
  return (
    <section aria-label="Mes chiffres" style={{ ...cardStyle(th), padding: '4px 22px', boxSizing: 'border-box' }}>
      <style>{`
        .rs-figs { display: grid; grid-template-columns: repeat(auto-fit, minmax(132px, 1fr)); gap: 20px 24px; margin: 0; padding: 20px 0; }
        .rs-line { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px 20px; align-items: center; padding: 14px 0; border-top: 1px solid ${th.line}; }
        .rs-track { grid-column: 1 / -1; }
        @media (min-width: 720px) {
          .rs-line { grid-template-columns: minmax(0, 1.1fr) minmax(0, 1.4fr) 190px; }
          .rs-track { grid-column: 2; grid-row: 1; }
          .rs-place { grid-column: 3; }
        }
      `}</style>
      {figures.length > 0 && (
        <dl className="rs-figs">
          {figures.map((f) => (
            <div key={f.label} style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
              <dt style={small}>{f.label}</dt>
              <dd style={{
                margin: 0, fontFamily: th.fontDisplay, fontSize: 28, fontWeight: 700, letterSpacing: -0.7, lineHeight: 1.1, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums',
                color: f.trend === 'up' ? th.successInk : f.trend === 'down' ? th.danger : th.text,
              }}>{f.value}</dd>
              {f.note && <dd style={{ ...small, margin: 0, fontSize: 13 }}>{f.note}</dd>}
            </div>
          ))}
        </dl>
      )}
      {lines.map((l, i) => {
        // 1er = tout à droite, dernier = tout à gauche.
        const at = l.total > 1 ? 1 - (l.rank - 1) / (l.total - 1) : 1;
        return (
          <div key={`${l.label}-${l.note}`} className="rs-line" style={i === 0 && figures.length === 0 ? { borderTop: 'none' } : undefined}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontFamily: th.fontUI, fontSize: 15, fontWeight: 600, color: th.text }}>{l.label}</div>
              {l.note && <div style={{ ...small, fontSize: 13 }}>{l.note}</div>}
            </div>
            <div className="rs-place" style={{ ...small, textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
              <strong style={{ fontFamily: th.fontDisplay, fontSize: 18, color: th.text }}>{placeLabel(l.rank)}</strong>{' '}sur {l.total.toLocaleString('fr-FR')}
            </div>
            <div className="rs-track" aria-hidden="true" style={{ position: 'relative', height: 14 }}>
              <div style={{ position: 'absolute', inset: '6px 0', borderRadius: 1, background: th.line }} />
              <div style={{
                position: 'absolute', top: 0, left: `calc(${at} * (100% - 14px))`, width: 14, height: 14, borderRadius: '50%', background: ACCENTS.lime,
                boxShadow: `inset -2px -2px 3px rgba(12,24,36,.28), 0 0 0 1.5px ${th.text}`,
              }} />
            </div>
          </div>
        );
      })}
    </section>
  );
}
