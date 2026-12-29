'use client';

import { ReactNode } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, blend, cardShadow, shade } from '@/lib/theme/theme';
import { Icon, IconName } from '@/components/ui/Icon';
import { ActivityDate } from '@/components/agenda/ActivityDate';
import { activityVariables } from '@/lib/theme/activityTheme';
import { CardStripe, Chip } from '@/components/ui/atoms';

export interface AgendaBilletProps {
  /** Couleur du club de l'entrée — teinte le bandeau, la tuile icône et le libellé du jour.
   *  Toujours celui du club de l'entrée, y compris pour le club courant (une seule règle). */
  startTime?: string;
  endTime?: string | null;
  timezone?: string;
  accent: string;
  kindIcon: IconName;
  /** Nom accessible de la tuile icône (« Réservation » / « Tournoi » / « Event » / « Cours »). */
  kindLabel: string;
  /** « 17h00–18h30 » ou « 09h00 » (event/tournoi sans plage de fin visible ici). */
  timeLabel: string;
  /** « jeu. 25 juil. · 1 h 30 ». Absent → la ligne n'est pas rendue (le panneau du jour porte
   *  déjà le jour en titre, pas besoin de le répéter). */
  dayLabel?: string;
  /** Pastille de droite du bandeau (places restantes / statut d'inscription). */
  status?: ReactNode;
  title: ReactNode;
  clubLabel: ReactNode;
  /** Rangée de pastilles sous le titre (sport, niveau, prix…). */
  chips?: ReactNode;
  children?: ReactNode;
  past?: boolean;
  /** Pose une pastille « Terminé » dans le bandeau. Réservé aux listes MIXTES, où une entrée
   *  passée côtoie une entrée à venir (le panneau du jour COURANT) : l'opacité seule ne se
   *  lit pas, et rien d'autre ne distingue la partie de ce matin de celle de ce soir. Inutile
   *  dans l'onglet « Passées » ou sur un jour révolu, où le titre le dit déjà. */
  pastMark?: boolean;
  /** Entrée d'un autre club : toute la carte devient un lien vers son app. */
  href?: string;
  /** Billet « signé » : anneau de cette couleur autour de la carte (marqueur « ça vous
   *  concerne », lisible d'un coup d'œil dans une grille de cartes identiques). Posé en
   *  CALQUE et non en `box-shadow: inset` du conteneur : un inset se peint sous le fond
   *  plein du bandeau, qui lui mangerait tout son bord haut. */
  ring?: string | null;
  /** Finition du billet horaire, activée uniquement sur les parties ouvertes. */
  appearance?: 'default' | 'featured';
}

/**
 * Coquille « billet » d'une carte d'agenda (spec 2026-07-25) : bandeau horaire teinté à
 * l'accent du club de l'entrée + corps clair. Présentation pure — aucune donnée métier,
 * aucun appel réseau. Remplie par `ReservationAgendaCard` (réservation padel) et
 * `AgendaEntryCard` (les 4 autres formes) ; utilisée par `DayPanel` et la liste
 * « À venir/Passées », qui n'ont plus à dupliquer ce rendu chacun de leur côté.
 */
export function AgendaBillet({
  startTime, endTime, timezone, accent, kindIcon, kindLabel, timeLabel, dayLabel, status, title, clubLabel, chips, children, past, pastMark, href, ring, appearance = 'default',
}: AgendaBilletProps) {
  const { th } = useTheme();
  if (startTime) {
    const dateKey = (iso: string) => new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone ?? 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date(iso));
    const showDay = !!dayLabel && !!endTime && dateKey(startTime) !== dateKey(endTime);
    const content = <>
      <CardStripe color={accent} />
      <div data-agenda-band style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, textTransform: 'uppercase', letterSpacing: .6, fontSize: 10.5, fontWeight: 750, color: 'var(--activity-ink)' }}><Icon name={kindIcon} size={13} />{kindLabel}</span>
        <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>{pastMark && <Chip tone="mute" icon="check">Terminé</Chip>}{status}</span>
      </div>
      <div style={{ display: 'flex', gap: 13, alignItems: 'flex-start' }}>
        <ActivityDate startTime={startTime} timezone={timezone ?? 'Europe/Paris'} accent={accent} />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontFamily: th.fontTitle, fontSize: 17.5, fontWeight: 600, lineHeight: 1.28, overflowWrap: 'anywhere' }}>{title}</div>
          <div style={{ fontSize: 12, lineHeight: 1.5, marginTop: 6, color: th.textMute }}>{timeLabel}{showDay ? [' · ', dayLabel].join('') : ''}</div>
          <div style={{ fontSize: 11.5, marginTop: 4, color: th.textMute }}>{clubLabel}</div>
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', background: th.surface2, borderTop: '1px solid ' + th.line, margin: '12px -16px -12px', padding: '9px 16px 12px' }}>
        {chips && <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>{chips}</div>}
        {children}
      </div>
      {ring && <span aria-hidden="true" data-billet-ring style={{ position: 'absolute', inset: 0, borderRadius: 20, pointerEvents: 'none', boxShadow: 'inset 0 0 0 2px ' + ring }} />}
    </>;
    const style = { ...activityVariables(th, accent), display: 'block', position: 'relative' as const, minWidth: 0,
      padding: '14px 16px 12px', fontFamily: th.fontUI, color: th.text, background: th.bgElev,
      borderRadius: 20, boxShadow: th.shadow, overflow: 'hidden', opacity: past ? .7 : 1, textDecoration: 'none' };
    return href ? <a href={href} style={style}>{content}</a> : <div style={style}>{content}</div>;
  }
  const featured = appearance === 'featured';
  const floodlit = th.mode === 'floodlit';
  const blueInk = floodlit ? '#bad6f7' : '#254f7e';
  const bandBg = featured
    ? `linear-gradient(115deg, ${blend(ACCENTS.blue, th.surface, floodlit ? 0.22 : 0.16)}, ${blend(ACCENTS.blue, th.surface, floodlit ? 0.12 : 0.08)})`
    : floodlit
    ? `linear-gradient(180deg, ${accent}2e, ${accent}12)`
    : `linear-gradient(180deg, ${accent}24, ${accent}10)`;
  const labelColor = featured ? blueInk : floodlit ? accent : shade(accent, 0.62);

  const cardStyle = {
    display: 'block' as const, position: 'relative' as const,
    background: th.surface, borderRadius: 20,
    boxShadow: featured ? cardShadow(floodlit
      ? '0 2px 4px rgba(0,0,0,0.18), 0 6px 18px rgba(0,0,0,0.18)'
      : '0 2px 4px rgba(20,25,35,0.06), 0 8px 24px rgba(20,25,35,0.09)') : th.shadow,
    border: featured ? `1px solid ${th.line}` : undefined, overflow: 'hidden' as const,
    opacity: past ? 0.7 : 1, textDecoration: 'none', color: 'inherit',
  };

  const content = (
    <>
      <div data-agenda-band style={{ background: bandBg, borderBottom: featured ? `1px solid ${th.line}` : undefined, padding: featured ? '18px' : '13px 16px 12px', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: featured ? 12 : 10, minWidth: 0 }}>
          <span title={kindLabel} style={{ flexShrink: 0, width: featured ? 30 : 24, height: featured ? 30 : 24, borderRadius: 8, background: th.surface, boxShadow: featured ? `inset 0 0 0 1px ${ACCENTS.blue}26` : undefined, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={kindIcon} size={14} color={labelColor} />
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontFamily: th.fontUI, fontWeight: featured ? 750 : 800, fontSize: featured ? 'clamp(24px, 5vw, 26px)' : 22, letterSpacing: -0.8, color: featured ? blueInk : th.text, lineHeight: featured ? 1.1 : 1, fontVariantNumeric: featured ? 'tabular-nums' : undefined, whiteSpace: featured ? 'nowrap' : undefined }}>
              {timeLabel}
            </div>
            {dayLabel && (
              <div style={{ fontFamily: th.fontUI, fontWeight: 600, fontSize: featured ? 12 : 11.5, letterSpacing: featured ? 0.5 : 0.35, textTransform: 'uppercase', color: featured ? (floodlit ? '#acc4de' : '#4b6684') : labelColor, marginTop: featured ? 7 : 5 }}>
                {dayLabel}
              </div>
            )}
          </div>
        </div>
        {/* marginLeft:auto (pas justifyContent:space-between sur le conteneur) : si la ligne
            manque de place (ex. "Vous jouez" + statut sur mobile), le statut passe sous
            l'horaire au lieu de le recouvrir — et reste épinglé à droite sur SA propre ligne. */}
        {(pastMark || status) && (
          <span style={{ marginLeft: 'auto', flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            {pastMark && <Chip tone="mute" icon="check">Terminé</Chip>}
            {status}
          </span>
        )}
      </div>
      <div style={{ padding: featured ? '16px 18px 18px' : '13px 16px 15px' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontFamily: th.fontUI, fontWeight: 700, fontSize: featured ? 17 : 16, color: th.text }}>{title}</span>
          <span style={{ fontFamily: th.fontUI, fontWeight: 500, fontSize: featured ? 13 : 14.5, color: th.textMute }}>{clubLabel}</span>
        </div>
        {chips && (
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: featured ? 6 : 8, marginTop: featured ? 12 : 9 }}>
            {chips}
          </div>
        )}
        {children}
      </div>
      {ring && (
        <span aria-hidden="true" data-billet-ring style={{
          position: 'absolute', inset: 0, borderRadius: 20, pointerEvents: 'none',
          boxShadow: `inset 0 0 0 2px ${ring}`,
        }} />
      )}
    </>
  );

  if (href) {
    return <a href={href} style={cardStyle}>{content}</a>;
  }
  return <div style={cardStyle}>{content}</div>;
}
