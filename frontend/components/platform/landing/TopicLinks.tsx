'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { TOPIC_PAGES, topicPath } from '@/lib/club/topicPages';
import { LandingSection } from './LandingSection';

/** Les pages par besoin, reliées entre elles et depuis la vitrine. `current` : la page affichée. */
export function TopicLinks({ current }: { current?: string }) {
  const { th } = useTheme();
  return (
    <LandingSection id="besoins" kicker="En détail" title={current ? 'À voir aussi' : 'Votre besoin, page par page'}>
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))' }}>
        {TOPIC_PAGES.filter((t) => t.slug !== current).map((t) => (
          <a key={t.slug} href={topicPath(t.slug)} style={{
            display: 'block', background: th.surface, borderRadius: 18, padding: '18px 20px', textDecoration: 'none',
            boxShadow: `0 0 0 1px ${th.line} inset`, fontFamily: th.fontUI,
          }}>
            <span style={{ display: 'block', fontSize: 16, fontWeight: 700, color: th.text }}>{t.label} →</span>
            <span style={{ display: 'block', fontSize: 14, lineHeight: 1.5, color: th.textMute, marginTop: 6 }}>{t.teaser}</span>
          </a>
        ))}
      </div>
    </LandingSection>
  );
}
