'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { TOPIC_PAGES, topicPath } from '@/lib/club/topicPages';
import { TWO_WAYS_LINK, TWO_WAYS_PATH } from '@/lib/club/twoWays';
import { LandingSection } from './LandingSection';

/** Les pages par besoin, reliées entre elles et depuis la vitrine. `current` : la page affichée. */
export function TopicLinks({ current }: { current?: string }) {
  const { th } = useTheme();
  const links = [...TOPIC_PAGES.map((t) => ({ href: topicPath(t.slug), label: t.label, teaser: t.teaser })), { href: TWO_WAYS_PATH, ...TWO_WAYS_LINK }];
  const here = current ? topicPath(current) : null;
  return (
    <LandingSection id="besoins" kicker="En détail" title={current ? 'À voir aussi' : 'Votre besoin, page par page'}>
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))' }}>
        {links.filter((l) => l.href !== here).map((l) => (
          <a key={l.href} href={l.href} style={{
            display: 'block', background: th.surface, borderRadius: 18, padding: '18px 20px', textDecoration: 'none',
            boxShadow: `0 0 0 1px ${th.line} inset`, fontFamily: th.fontUI,
          }}>
            <span style={{ display: 'block', fontSize: 16, fontWeight: 700, color: th.text }}>{l.label} →</span>
            <span style={{ display: 'block', fontSize: 14, lineHeight: 1.5, color: th.textMute, marginTop: 6 }}>{l.teaser}</span>
          </a>
        ))}
      </div>
    </LandingSection>
  );
}
