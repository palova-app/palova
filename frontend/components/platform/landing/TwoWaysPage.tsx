'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import { Icon } from '@/components/ui/Icon';
import { HERO } from '@/lib/club/landingContent';
import { COMPARISON, HOSTED, PUBLIC_REPO_URL, SELF, TWO_WAYS_PAGE, TWO_WAYS_QUESTIONS, WAYS, type WayDef } from '@/lib/club/twoWays';
import { LandingAccess } from './LandingAccess';
import { LandingHeader, PAGE_BG } from './LandingHeader';
import { LandingSection } from './LandingSection';
import { TopicLinks } from './TopicLinks';

/**
 * /pour-les-clubs/deux-facons : hébergé par nous, ou installé par le club.
 * ⚠️ Ouverte à tous comme la vitrine : aucun lien vers une page fermée (un test le garde).
 * ⚠️ Les deux cartes arrivent AVANT toute explication : le gérant choisit, puis lit le détail.
 */
export function TwoWaysPage() {
  const { th, mode } = useTheme();
  const h3: React.CSSProperties = {
    fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 19, lineHeight: 1.25, letterSpacing: -0.3, color: th.text, margin: 0,
  };
  const small: React.CSSProperties = { fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, color: th.textMute, margin: 0 };
  const value: React.CSSProperties = { fontFamily: th.fontUI, fontSize: 15, lineHeight: 1.5, color: th.text, margin: '2px 0 0' };
  return (
    <div id="haut" style={{ minHeight: '100vh', background: PAGE_BG[mode], overflowX: 'clip' }}>
      <LandingHeader base="/pour-les-clubs" />
      <main>
        <section style={{ padding: 'clamp(36px, 6vw, 64px) 20px 0' }}>
          <div style={{ maxWidth: 1000, margin: '0 auto' }}>
            <div style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, color: th.textMute }}>{TWO_WAYS_PAGE.kicker}</div>
            <h1 style={{
              fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 'clamp(38px, 6vw, 58px)', lineHeight: 1,
              letterSpacing: -1.6, color: th.text, margin: '12px 0 0', textWrap: 'balance',
            }}>
              {TWO_WAYS_PAGE.title}
            </h1>
            <p style={{ fontFamily: th.fontUI, fontSize: 17, lineHeight: 1.55, color: th.textMute, margin: '16px 0 0', maxWidth: 600 }}>
              {TWO_WAYS_PAGE.intro}
            </p>
            <p style={{ fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 700, color: th.text, margin: '12px 0 0' }}>{HERO.beta}</p>
            <div style={{ display: 'grid', gap: 16, marginTop: 28, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))' }}>
              {WAYS.map((w) => <WayCard key={w.id} way={w} main={w.id === HOSTED.id} />)}
            </div>
          </div>
        </section>

        <LandingSection id="comparer" kicker="Point par point" title="Qui s'occupe de quoi">
          <div style={{ background: th.surface, borderRadius: 18, padding: '4px 20px', boxShadow: `0 0 0 1px ${th.line} inset` }}>
            {COMPARISON.map((row, i) => (
              <div key={row.label} style={{ borderTop: i ? `1px solid ${th.line}` : 'none', padding: '16px 0' }}>
                <h3 style={{ ...h3, fontSize: 16 }}>{row.label}</h3>
                <dl style={{ display: 'grid', gap: '10px 24px', margin: '8px 0 0', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))' }}>
                  <div><dt style={small}>{HOSTED.title}</dt><dd style={value}>{row.hosted}</dd></div>
                  <div><dt style={small}>{SELF.title}</dt><dd style={value}>{row.self}</dd></div>
                </dl>
              </div>
            ))}
          </div>
        </LandingSection>

        <LandingSection id="faq" kicker="En clair" title="Vos questions">
          <div style={{ display: 'grid', gap: 22 }}>
            {TWO_WAYS_QUESTIONS.map((q) => (
              <div key={q.question}>
                <h3 style={h3}>{q.question}</h3>
                <p style={{ fontFamily: th.fontUI, fontSize: 15.5, lineHeight: 1.6, color: th.textMute, margin: '8px 0 0' }}>{q.answer}</p>
              </div>
            ))}
          </div>
          <a href={PUBLIC_REPO_URL} target="_blank" rel="noreferrer" style={{
            display: 'inline-block', marginTop: 22, fontFamily: th.fontUI, fontSize: 15, fontWeight: 700, color: th.text, textDecoration: 'underline', textUnderlineOffset: 3,
          }}>
            Voir le code de Palova sur GitHub
          </a>
        </LandingSection>
        <TopicLinks current="deux-facons" />
        <LandingAccess />
      </main>
    </div>
  );
}

function WayCard({ way, main }: { way: WayDef; main: boolean }) {
  const { th } = useTheme();
  const external = way.cta.href.startsWith('http');
  return (
    <article aria-label={way.title} style={{
      display: 'flex', flexDirection: 'column', background: th.surface, borderRadius: 24, padding: 'clamp(22px, 4vw, 30px)',
      boxShadow: main ? `0 0 0 2px ${ACCENTS.blue} inset` : `0 0 0 1px ${th.line} inset`,
    }}>
      <span style={{
        alignSelf: 'flex-start', borderRadius: 999, padding: '5px 12px', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700,
        color: th.text, background: main ? `${ACCENTS.blue}33` : `${ACCENTS.emerald}26`,
      }}>
        {way.label}
      </span>
      <h2 style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 30, letterSpacing: -0.8, color: th.text, margin: '14px 0 0' }}>{way.title}</h2>
      <p style={{ fontFamily: th.fontUI, fontSize: 15.5, lineHeight: 1.55, color: th.textMute, margin: '8px 0 0' }}>{way.text}</p>
      <ul style={{ listStyle: 'none', display: 'grid', gap: 10, margin: '18px 0 0', padding: 0 }}>
        {way.points.map((p) => (
          <li key={p} style={{ display: 'flex', gap: 10, fontFamily: th.fontUI, fontSize: 15, lineHeight: 1.45, color: th.text }}>
            <Icon name="check" size={16} color={ACCENTS.emerald} style={{ flexShrink: 0, marginTop: 3 }} />{p}
          </li>
        ))}
      </ul>
      {way.status && (
        <p style={{
          fontFamily: th.fontUI, fontSize: 14, lineHeight: 1.5, color: th.text, margin: '18px 0 0', padding: '12px 14px',
          borderRadius: 14, background: `${ACCENTS.apricot}26`,
        }}>
          {way.status}
        </p>
      )}
      <div style={{ marginTop: 'auto', paddingTop: 22 }}>
        <a href={way.cta.href} {...(external ? { target: '_blank', rel: 'noreferrer' } : {})} style={{
          display: 'inline-block', borderRadius: 30, padding: '13px 22px', fontFamily: th.fontUI, fontSize: 15, fontWeight: 700, textDecoration: 'none',
          ...(main ? { background: th.text, color: th.bg } : { color: th.text, boxShadow: `0 0 0 1.5px ${th.text} inset` }),
        }}>
          {way.cta.label}
        </a>
      </div>
    </article>
  );
}
