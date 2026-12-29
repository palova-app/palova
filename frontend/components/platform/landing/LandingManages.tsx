'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Icon } from '@/components/ui/Icon';
import { MANAGES } from '@/lib/club/landingContent';
import { LandingSection } from './LandingSection';

/**
 * Tout ce que le logiciel gère, d'un coup d'œil, avant les scènes détaillées.
 * ⚠️ Seulement des ancres de la page : elle est ouverte à tous, le reste de la prod ne l'est pas.
 */
export function LandingManages() {
  const { th } = useTheme();
  return (
    <LandingSection id="logiciel" kicker={MANAGES.kicker} title={MANAGES.title}>
      <ul style={{
        listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 12,
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))',
      }}>
        {MANAGES.items.map((it) => {
          const inner = (
            <>
              <span style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 17, fontWeight: 700, color: th.text }}>
                <Icon name={it.icon} size={18} color={th.text} />{it.title}
              </span>
              <span style={{ display: 'block', marginTop: 6, fontSize: 15, lineHeight: 1.5, color: th.textMute }}>{it.text}</span>
            </>
          );
          const box: React.CSSProperties = {
            display: 'block', height: '100%', boxSizing: 'border-box', background: th.surface, borderRadius: 18,
            padding: '18px 20px', boxShadow: `0 0 0 1px ${th.line} inset`, fontFamily: th.fontUI, textDecoration: 'none',
          };
          return (
            <li key={it.title}>
              {it.href ? <a href={it.href} style={box}>{inner}</a> : <div style={box}>{inner}</div>}
            </li>
          );
        })}
      </ul>
    </LandingSection>
  );
}
