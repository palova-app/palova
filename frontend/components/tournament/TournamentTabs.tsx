'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { inkOn } from '@/lib/theme/theme';
import { LIVE, signatureMark } from '@/lib/tournament/tournamentTheme';
import { useTournoiTints } from '@/components/tournament/TournoiPaletteProvider';

/** Texte réservé aux lecteurs d'écran. */
const SR_ONLY: React.CSSProperties = {
  position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap',
};

/**
 * Les bascules de la section tournoi, en DEUX rangs qui ne se ressemblent pas.
 *
 * ⚠️ Les onglets de page (Accueil · Paires · Tableau · Classement) et la bascule de vue
 * (Liste / Arbre) étaient deux rangées de `PillTabs` identiques, empilées à 30 px d'écart :
 * huit lozenges détachées, deux allumées, aucune hiérarchie — le motif de 2015 que l'écran
 * de salle a déjà quitté.
 *
 * - `page` : une barre d'onglets soulignée, posée sur un filet. C'est de la NAVIGATION entre
 *   sections, donc du texte ; le souligné prend la SIGNATURE du tournoi depuis le 2026-09-23
 *   (la barre vit sur le papier de l'épreuve), plus l'accent du club.
 * - `segment` : un seul conteneur, des segments plats, l'actif en pavé d'encre — le segmenté de
 *   l'écran de salle. Il dit « une seule vue à la fois » du même objet.
 *
 * ⚠️ Des `<button aria-pressed>` comme `PillTabs` : les tests et les lecteurs d'écran qui
 * cherchent « Paires » ou « Arbre » les retrouvent au même rôle.
 */
export function TournamentTabs<T extends string>({ options, value, onChange, variant, ariaLabel }: {
  options: { value: T; label: string; count?: number; live?: boolean }[];
  value: T;
  onChange: (v: T) => void;
  variant: 'page' | 'segment';
  ariaLabel?: string;
}) {
  const { th } = useTheme();
  const tints = useTournoiTints();

  if (variant === 'page') {
    // ⚠️ Le souligné prend la SIGNATURE du tournoi, plus l'accent du club : ce sont les
    // sections de l'ÉPREUVE, et la barre vit sur son papier (2026-09-23).
    // ⚠️ `outline: none`, et RIEN de dessiné au `:focus-visible` sinon l'encre pleine : Chrome
    // l'allume aussi au CLIC sur ces onglets — un cadre, puis un soulignement en deux morceaux
    // sous le mot et le compteur, ont été vus en capture (2026-09-23). Le cadre qui entourait l'onglet
    // actif venait du focus laissé par le clic, pas d'un choix de dessin.
    const sig = signatureMark(th.mode, tints.signature);
    return (
      <div role="group" aria-label={ariaLabel} className="pl-page-tabs"
        style={{ display: 'flex', gap: 'clamp(16px, 3.4vw, 26px)', borderBottom: `1px solid ${th.line}`, overflowX: 'auto', scrollbarWidth: 'none' }}>
        <style>{`.pl-page-tabs button:focus-visible{color:${th.text}}`}</style>
        {options.map((o) => {
          const on = o.value === value;
          return (
            <button key={o.value} type="button" aria-pressed={on} onClick={() => onChange(o.value)}
              style={{
                border: 'none', background: 'transparent', cursor: 'pointer', flexShrink: 0, outline: 'none',
                padding: '12px 0', marginBottom: -1,
                display: 'inline-flex', alignItems: 'baseline', gap: 6,
                fontFamily: th.fontUI, fontSize: 15.5, fontWeight: on ? 650 : 500,
                color: on ? th.text : th.textMute,
                // Le souligné remplace le filet sous l'onglet actif (d'où la marge de -1 px).
                borderBottom: `3px solid ${on ? `var(--tp-event-accent, ${sig})` : 'transparent'}`,
                transition: 'color .15s, border-color .15s',
              }}>
              {o.label}
              {o.count != null && (
                <span style={{ fontFamily: th.fontMono, fontVariantNumeric: 'tabular-nums', fontSize: 12.5, fontWeight: 600, color: th.textMute }}>
                  {o.count}
                </span>
              )}
              {/* ⚠️ Le vert du DIRECT (`LIVE`), jamais `LiveDot`, qui prend l'accent du club. */}
              {o.live && (
                <>
                  <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: '50%', background: LIVE, alignSelf: 'center' }} />
                  <span style={SR_ONLY}>en direct</span>
                </>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div role="group" aria-label={ariaLabel}
      style={{ display: 'inline-flex', gap: 2, padding: 3, borderRadius: 11, background: th.surface2 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" aria-pressed={on} onClick={() => onChange(o.value)}
            style={{
              border: 'none', cursor: 'pointer', borderRadius: 8, padding: '6px 14px',
              fontFamily: th.fontUI, fontSize: 13, fontWeight: 600,
              // L'actif est un pavé de l'ENCRE du mode, son texte tranché par `inkOn` : la paire
              // s'inverse d'un bloc entre jour et nuit, comme le segmenté de l'écran de salle.
              background: on ? th.text : 'transparent',
              color: on ? inkOn(th.text) : th.textMute,
            }}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
