'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { SPORTS_BAND } from '@/lib/club/landingContent';

/** Le bandeau des sports, juste sous le hero : le tennis ne doit pas se lire en bas de page. */
export function LandingSports() {
  const { th } = useTheme();
  return (
    <section aria-label="Sports" style={{ padding: '0 20px' }}>
      <div style={{
        maxWidth: 1120, margin: '0 auto', borderTop: `1px solid ${th.line}`, borderBottom: `1px solid ${th.line}`,
        padding: '28px 0', display: 'flex', flexWrap: 'wrap', gap: '10px 40px', alignItems: 'baseline',
      }}>
        <strong style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 22, letterSpacing: -0.4, color: th.text }}>
          {SPORTS_BAND.title}
        </strong>
        <p style={{ fontFamily: th.fontUI, fontSize: 15.5, lineHeight: 1.55, color: th.textMute, margin: 0, flex: '1 1 380px' }}>
          {SPORTS_BAND.body}
        </p>
      </div>
    </section>
  );
}
