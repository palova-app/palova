'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useTournoiTints } from '@/components/tournament/TournoiPaletteProvider';
import { LIVE, heading, liveInk, meta, notionInk, rowRule } from '@/lib/tournament/tournamentTheme';
import { formatElapsed, liveMinutes } from '@/lib/tournament/tournamentDraw';
import { liveMatches } from '@/lib/level/playerPage';
import { teamLabel } from '@/components/tournament/DrawMatchCard';
import type { PublicDrawMatch } from '@/lib/api';

/**
 * **Ce qui se joue en ce moment** — le terrain d'abord, dans la teinte `court`, comme sur
 * l'écran de salle : c'est le repère de celui qui cherche où aller regarder.
 *
 * ⚠️ Des rangées à filets, jamais des cartes. Plafonné à `LIVE_NOW_MAX` : au-delà, c'est le
 * tableau qui répond, et le bouton y mène.
 * ⚠️ Le point est le vert du DIRECT (`LIVE`), pas `LiveDot`, qui prend l'accent du club.
 */
export function LiveNow({ matches, now, onSeeAll }: { matches: PublicDrawMatch[]; now: Date | null; onSeeAll: () => void }) {
  const { th } = useTheme();
  const tints = useTournoiTints();
  const live = liveMatches(matches);
  if (live.length === 0) return null;
  return (
    <section aria-label="En ce moment" style={{ marginTop: 30 }}>
      <h2 style={{ ...heading(th, 'section'), display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
        <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: LIVE }} />
        En ce moment
      </h2>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {live.map((m, i) => (
          <li key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '12px 0', ...rowRule(th, i === live.length - 1) }}>
            <span style={{ fontFamily: th.fontUI, fontSize: 15, fontWeight: 700, color: notionInk(th.mode, tints.court), width: 'clamp(58px, 16vw, 88px)', flexShrink: 0 }}>
              {m.courtLabel ?? 'Terrain'}
            </span>
            <span style={{ flex: 1, minWidth: 0, fontFamily: th.fontUI, fontSize: 14.5, lineHeight: 1.4, color: th.text }}>
              <span style={{ display: 'block' }}>{teamLabel(m.teamA)}</span>
              <span style={{ display: 'block' }}>{teamLabel(m.teamB)}</span>
            </span>
            <span style={{ textAlign: 'right', flexShrink: 0 }}>
              <span style={{ ...meta(th, 12.5), display: 'block' }}>{m.label}</span>
              {now && (
                <span style={{ fontFamily: th.fontUI, fontVariantNumeric: 'tabular-nums', fontSize: 14, fontWeight: 650, color: liveInk(th.mode) }}>
                  {formatElapsed(liveMinutes(m.startedAt, now))}
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onSeeAll} style={{
        marginTop: 10, border: 'none', background: 'transparent', padding: 0, cursor: 'pointer',
        fontFamily: th.fontUI, fontSize: 14, fontWeight: 650, color: th.text,
        textDecoration: 'underline', textUnderlineOffset: 3,
      }}>
        Voir le tableau
      </button>
    </section>
  );
}
