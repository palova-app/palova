'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { AUTONOMY } from '@/lib/club/landingContent';
import { LandingSection } from './LandingSection';

/**
 * Le club sans accueil : il dit ce qu'il utilise, nous nous adaptons.
 * ⚠️ La note « pas encore en service » reste VISIBLE tant qu'aucun matériel n'est relié.
 */
export function LandingAutonomy() {
  const { th } = useTheme();
  return (
    <LandingSection id="autonome" kicker={AUTONOMY.kicker} title={AUTONOMY.title} subtitle={AUTONOMY.subtitle}>
      <ol style={{
        listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 12,
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))',
      }}>
        {AUTONOMY.steps.map((s, i) => (
          <li key={s.title} style={{
            background: th.surface, borderRadius: 18, padding: '18px 20px', fontFamily: th.fontUI,
            boxShadow: `0 0 0 1px ${th.line} inset`,
          }}>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, lineHeight: 1.3, color: th.text }}>{i + 1}. {s.title}</h3>
            <p style={{ margin: '6px 0 0', fontSize: 15, lineHeight: 1.5, color: th.textMute }}>{s.text}</p>
          </li>
        ))}
      </ol>
      <p style={{ fontFamily: th.fontUI, fontSize: 15, lineHeight: 1.55, color: th.textMute, margin: '16px 0 0' }}>{AUTONOMY.note}</p>
      <a href="#pilote" style={{
        display: 'inline-block', marginTop: 16, borderRadius: 30, padding: '12px 20px', background: th.text, color: th.bg,
        fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 800, textDecoration: 'none',
      }}>{AUTONOMY.cta}</a>
    </LandingSection>
  );
}
