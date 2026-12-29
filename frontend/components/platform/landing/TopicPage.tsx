'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import type { TopicPageDef } from '@/lib/club/topicPages';
import { LandingAccess } from './LandingAccess';
import { LandingHeader, PAGE_BG } from './LandingHeader';
import { LandingHero } from './LandingHero';
import { LandingSection } from './LandingSection';
import { TopicLinks } from './TopicLinks';

/**
 * Une page par besoin (/pour-les-clubs/<slug>) : la réponse à UNE recherche de gérant, puis les
 * mêmes deux gestes que la vitrine.
 * ⚠️ Ouverte à tous comme la vitrine : aucun lien vers une page fermée (un test le garde).
 * ⚠️ Les réponses sont écrites en clair, pas repliées : un moteur de recherche ne clique pas.
 */
export function TopicPage({ topic }: { topic: TopicPageDef }) {
  const { th, mode } = useTheme();
  const h3: React.CSSProperties = {
    fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 19, lineHeight: 1.25, letterSpacing: -0.3, color: th.text, margin: 0,
  };
  const p: React.CSSProperties = {
    fontFamily: th.fontUI, fontSize: 15.5, lineHeight: 1.6, color: th.textMute, margin: '8px 0 0',
  };
  return (
    <div id="haut" style={{ minHeight: '100vh', background: PAGE_BG[mode], overflowX: 'clip' }}>
      <LandingHeader base="/pour-les-clubs" />
      <main>
        <LandingHero kicker={topic.kicker} title={topic.title} body={topic.intro} media={topic.media} />
        <LandingSection id="details" kicker={topic.label} title={topic.blocksTitle}>
          <div style={{ display: 'grid', gap: '28px 36px', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))' }}>
            {topic.blocks.map((b) => (
              <div key={b.title} style={{ borderTop: `1px solid ${th.line}`, paddingTop: 16 }}>
                <h3 style={h3}>{b.title}</h3>
                <p style={p}>{b.text}</p>
              </div>
            ))}
          </div>
        </LandingSection>
        <LandingSection id="faq" kicker="En clair" title="Vos questions">
          <div style={{ display: 'grid', gap: 22 }}>
            {topic.questions.map((q) => (
              <div key={q.question}>
                <h3 style={h3}>{q.question}</h3>
                <p style={p}>{q.answer}</p>
              </div>
            ))}
          </div>
        </LandingSection>
        <TopicLinks current={topic.slug} />
        <LandingAccess />
      </main>
    </div>
  );
}
