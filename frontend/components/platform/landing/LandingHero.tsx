'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import { HERO_GRADIENT, HERO_INK, HERO_INK_MUTED } from '@/components/agenda/AgendaHero';
import { Icon } from '@/components/ui/Icon';
import { HERO, SHOWCASE, type ShowcaseMediaDef } from '@/lib/club/landingContent';
import { TWO_WAYS_PATH } from '@/lib/club/twoWays';
import { DeviceFrame } from './DeviceFrame';
import { ShowcaseMedia } from './ShowcaseMedia';

/**
 * Le hero : la promesse, les deux gestes (ancres vers le bas de page), et la scène la plus
 * parlante en vidéo, la partie qui se remplit.
 * ⚠️ Brume bleue et encres FIXES, comme tous les heros du site : c'est un objet, pas une surface.
 * ⚠️ Aucun lien vers une page fermée (`/clubs/new`, `/login`) : la page est ouverte à tous, le
 * reste de la prod ne l'est pas.
 * Les pages par besoin le reprennent avec leur propre promesse ; sans rien, c'est la vitrine.
 */
export function LandingHero({ kicker = HERO.kicker, title = HERO.title, body = HERO.body, media = SHOWCASE[0].media }: {
  kicker?: string; title?: string; body?: string; media?: ShowcaseMediaDef;
}) {
  const { th } = useTheme();
  return (
    <section style={{ padding: '18px 16px 0' }}>
      <div style={{
        position: 'relative', overflow: 'hidden', borderRadius: 28, background: HERO_GRADIENT, color: HERO_INK,
        padding: 'clamp(34px, 6vw, 72px) clamp(22px, 5vw, 64px)', maxWidth: 1180, margin: '0 auto',
      }}>
        <span aria-hidden="true" style={{
          position: 'absolute', right: -140, top: -160, width: 460, height: 460, borderRadius: '50%',
          background: `radial-gradient(circle, ${ACCENTS.blue}33, transparent 62%)`,
        }} />
        <div className="pl-vitrine-row" style={{ position: 'relative' }}>
          <div className="pl-vitrine-copy">
            <div style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, color: HERO_INK_MUTED }}>{kicker}</div>
            <h1 style={{
              fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 'clamp(40px, 7vw, 68px)', lineHeight: 0.98,
              letterSpacing: -2, margin: '16px 0 0', textWrap: 'balance',
            }}>
              {title}
            </h1>
            <p style={{ fontFamily: th.fontUI, fontSize: 18, lineHeight: 1.55, color: HERO_INK_MUTED, margin: '22px 0 0', maxWidth: 500 }}>
              {body}
            </p>
            <p style={{
              display: 'inline-block', margin: '20px 0 0', padding: '9px 16px', borderRadius: 18,
              background: 'rgba(255,255,255,0.62)', fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 700, color: HERO_INK,
            }}>
              {HERO.beta}
            </p>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 24 }}>
              <a href="#pilote" style={cta(th, HERO_INK, '#f7f5ee')}>Ouvrir mon club</a>
              <a href="#demo" style={cta(th, 'rgba(255,255,255,0.78)', HERO_INK)}>Voir la démo</a>
            </div>
            <ul style={{ listStyle: 'none', display: 'flex', flexWrap: 'wrap', gap: '8px 18px', margin: '26px 0 0', padding: 0 }}>
              {HERO.claims.map((c) => (
                <li key={c} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600, color: HERO_INK }}>
                  <Icon name="check" size={13} color={ACCENTS.emerald} />{c}
                </li>
              ))}
              {/* Sur téléphone, où le menu est masqué, c'est le seul accès en haut de page. */}
              <li style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600 }}>
                <Icon name="check" size={13} color={ACCENTS.emerald} />
                <a href={TWO_WAYS_PATH} style={{ color: HERO_INK, textDecoration: 'underline', textUnderlineOffset: 3, padding: '6px 0' }}>{HERO.openClaim}</a>
              </li>
            </ul>
          </div>
          <div className="pl-vitrine-media">
            <DeviceFrame kind={media.frame}><ShowcaseMedia media={media} /></DeviceFrame>
          </div>
        </div>
      </div>
    </section>
  );
}

function cta(th: ReturnType<typeof useTheme>['th'], bg: string, fg: string): React.CSSProperties {
  return {
    display: 'inline-block', borderRadius: 30, padding: '15px 26px', fontFamily: th.fontUI, fontWeight: 700,
    fontSize: 15.5, textDecoration: 'none', background: bg, color: fg, whiteSpace: 'nowrap',
  };
}
