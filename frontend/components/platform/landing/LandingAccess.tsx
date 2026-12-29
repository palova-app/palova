'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { PILOT, DEMO } from '@/lib/club/landingContent';
import { PilotForm } from './PilotForm';
import { DemoAccessForm } from './DemoAccessForm';

/** La fin de page : les deux gestes, côte à côte au-dessus de 900 px. L'ouverture du club d'abord. */
export function LandingAccess() {
  const { th } = useTheme();
  const card: React.CSSProperties = {
    background: th.surface, borderRadius: 24, padding: 'clamp(24px, 4vw, 40px)',
    boxShadow: `0 0 0 1px ${th.line} inset`, minWidth: 0, scrollMarginTop: 80,
  };
  const h: React.CSSProperties = {
    fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 30, letterSpacing: -0.8, color: th.text, margin: 0,
  };
  const p: React.CSSProperties = {
    fontFamily: th.fontUI, fontSize: 15.5, lineHeight: 1.55, color: th.textMute, margin: '12px 0 20px',
  };
  return (
    <section aria-label="Nous rejoindre" style={{ padding: '72px 16px 96px' }}>
      <div style={{
        maxWidth: 1120, margin: '0 auto', display: 'grid', gap: 20, alignItems: 'start',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))',
      }}>
        <div id="pilote" style={card}>
          <h2 style={h}>{PILOT.title}</h2>
          <p style={{ ...p, marginBottom: 10 }}>{PILOT.intro}</p>
          <ul style={{ margin: '0 0 20px', paddingLeft: 18, fontFamily: th.fontUI, fontSize: 15, lineHeight: 1.7, color: th.text }}>
            {PILOT.benefits.map((b) => <li key={b}>{b}</li>)}
          </ul>
          <PilotForm />
        </div>
        <div id="demo" style={card}>
          <h2 style={h}>{DEMO.title}</h2>
          <p style={p}>{DEMO.intro}</p>
          <DemoAccessForm />
        </div>
      </div>
    </section>
  );
}
