'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import { TwoWaysNote } from '@/components/platform/TwoWaysNote';
import { LandingSection } from './LandingSection';
import { PRICING_CASES, PRICING_TEASER } from '@/lib/club/landingContent';

/** Les deux cas côte à côte (comptoir / en ligne) : le même message que le mail et les réseaux. */
export function LandingPricingTeaser() {
  const { th } = useTheme();
  const tint: Record<string, string> = { comptoir: ACCENTS.emerald, 'en-ligne': ACCENTS.blue };
  return (
    <LandingSection id="tarifs" kicker="Tarifs" title="0 € par mois.">
      <p style={{ fontFamily: th.fontUI, fontSize: 16, color: th.textMute, margin: '0 0 16px', maxWidth: 620, lineHeight: 1.55 }}>
        {PRICING_TEASER}
      </p>
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))' }}>
        {PRICING_CASES.map((c) => (
          <div key={c.id} style={{ background: `${tint[c.id]}14`, border: `1px solid ${tint[c.id]}44`, borderRadius: 18, padding: '20px 22px' }}>
            <div style={{ fontFamily: th.fontUI, fontSize: 12, fontWeight: 800, letterSpacing: 1.1, textTransform: 'uppercase', color: tint[c.id] }}>{c.label}</div>
            <div style={{ fontFamily: th.fontDisplay, fontSize: 52, fontWeight: 700, letterSpacing: -1.5, color: th.text, lineHeight: 1.05, marginTop: 6 }}>{c.big}</div>
            <div style={{ fontFamily: th.fontUI, fontSize: 15, color: th.text, marginTop: 6, lineHeight: 1.5 }}>{c.text}</div>
          </div>
        ))}
      </div>
      <a href="/tarifs" style={{
        display: 'inline-block', marginTop: 16, borderRadius: 11, padding: '11px 18px', fontFamily: th.fontUI,
        fontWeight: 700, fontSize: 14, textDecoration: 'none', background: th.text, color: th.bg, whiteSpace: 'nowrap',
      }}>
        Voir le détail des tarifs →
      </a>
      <TwoWaysNote style={{ marginTop: 22, fontSize: 16 }} />
    </LandingSection>
  );
}
