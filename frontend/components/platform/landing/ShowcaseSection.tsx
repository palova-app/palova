'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { tintInk, ACCENTS, NAV_TINTS, TOURNAMENT_TINT } from '@/lib/theme/theme';
import type { ShowcaseDef } from '@/lib/club/landingContent';
import { DeviceFrame } from './DeviceFrame';
import { ShowcaseMedia } from './ShowcaseMedia';

/** Une teinte par section, prise dans les teintes de repérage existantes (jamais une nouvelle). */
const TINTS: Record<string, string> = {
  parties: NAV_TINTS.communaute, niveau: NAV_TINTS.jeu, ouverture: NAV_TINTS.quotidien,
  tournois: TOURNAMENT_TINT, chat: NAV_TINTS.communaute, fiche: NAV_TINTS.configuration,
  site: NAV_TINTS.quotidien, caisse: NAV_TINTS.finances, paiement: NAV_TINTS.communaute,
};

/**
 * Une section de la vitrine : une scène, un titre, un texte, des points, un média dans son cadre.
 * ⚠️ L'alternance gauche/droite ne vaut qu'au-dessus de 900 px (`.pl-vitrine-row`, globals.css) :
 * en dessous, le média passe AU-DESSUS du texte, toujours, parce que c'est lui qui arrête le pouce.
 * ⚠️ Le texte teinté passe par `tintInk` : une teinte de repérage brute ne tient pas 4,5:1.
 */
export function ShowcaseSection({ def, index }: { def: ShowcaseDef; index: number }) {
  const { th, mode } = useTheme();
  const tint = TINTS[def.id] ?? th.accent;
  const reversed = index % 2 === 1;

  return (
    <section id={def.id} aria-labelledby={`${def.id}-title`} className="pl-vitrine-section" style={{ scrollMarginTop: 80 }}>
      <div className={`pl-vitrine-row${reversed ? ' is-reversed' : ''}`}>
        <div className="pl-vitrine-media">
          <DeviceFrame kind={def.media.frame}><ShowcaseMedia media={def.media} /></DeviceFrame>
        </div>
        <div className="pl-vitrine-copy">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 4, background: tint }} />
            <span style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, color: tintInk(mode, tint) }}>{def.kicker}</span>
          </div>
          <p style={{ fontFamily: th.fontUI, fontSize: 16, lineHeight: 1.55, fontStyle: 'italic', color: th.textMute, margin: '18px 0 0', maxWidth: 480 }}>
            {def.scene}
          </p>
          <h2 id={`${def.id}-title`} style={{
            fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 'clamp(30px, 4.4vw, 44px)', lineHeight: 1.05,
            letterSpacing: -1.1, color: th.text, margin: '14px 0 0', textWrap: 'balance',
          }}>
            {def.title}
          </h2>
          <p style={{ fontFamily: th.fontUI, fontSize: 17, lineHeight: 1.6, color: th.text, margin: '18px 0 0', maxWidth: 500 }}>
            {def.body}
          </p>
          <ul style={{ listStyle: 'none', padding: 0, margin: '24px 0 0', display: 'grid', gap: 0, maxWidth: 500 }}>
            {def.points.map((p) => (
              <li key={p} style={{
                display: 'flex', gap: 12, alignItems: 'baseline', fontFamily: th.fontUI, fontSize: 15, lineHeight: 1.5,
                color: th.textMute, borderTop: `1px solid ${th.line}`, padding: '11px 0',
              }}>
                <span aria-hidden="true" style={{ flexShrink: 0, width: 14, height: 2, background: tint, transform: 'translateY(-4px)' }} />
                {p}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
