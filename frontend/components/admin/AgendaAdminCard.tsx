'use client';
import { ReactNode } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Theme, ACCENTS } from '@/lib/theme/theme';
import { activityTint, activityVariables } from '@/lib/theme/activityTheme';
import { IconName } from '@/components/ui/Icon';
import { CardStripe } from '@/components/ui/atoms';
import { AgendaCardHeader } from '@/components/agenda/AgendaCardHeader';
import { AgendaGroupKey } from '@/lib/admin/adminAgenda';

export function groupAccentColor(th: Theme, key: AgendaGroupKey): string {
  switch (key) {
    case 'draft': return ACCENTS.apricot;
    case 'upcoming': return ACCENTS.emerald;
    case 'cancelled': return ACCENTS.coral;
    default: return th.textFaint; // past
  }
}

export interface AgendaAdminCardProps {
  icon: IconName;              // trophy (tournoi) / bolt (event)
  accent: string;             // teinte de la tuile d'icône (apricot / cyan)
  stripe: AgendaGroupKey;     // couleur du liseré latéral
  faded?: boolean;            // passé / annulé → estompé
  tag: string;                // « P500 · MESSIEURS » / « MÊLÉE »
  title: string;
  startTime?: string;
  endTime?: string | null;
  timezone?: string;
  dateLabel: string;
  deadline?: string | null;   // ISO — compte à rebours (masqué si passé)
  now: Date | null;           // null avant le mount
  ratio: number | null;       // remplissage 0..1, null = pas de jauge
  full?: boolean;
  countLabel: string;         // « 9 / 12 binômes » / « 12 / 20 inscrits »
  waitlist?: number;          // K en liste d'attente
  chips?: (string | null | undefined)[];
  /** Contrôle d'information posé dans la ligne d'infos (ex. pastille J/A). Pas une action :
   *  il décrit l'objet, il ne le fait pas changer d'état. */
  info?: ReactNode;
  actions: ReactNode;
  /** Grille 2 colonnes (page Tournois) : les actions passent sur leur propre ligne pleine
   * largeur — sinon leur groupe (select J/A + 4 boutons), non compressible (`flexShrink:0`),
   * déborde du bord de carte au lieu de passer à la ligne dans une colonne à moitié moins large. */
  stackActions?: boolean;
}

export function AgendaAdminCard(props: AgendaAdminCardProps) {
  const { th } = useTheme();
  const { icon, faded, tag, title, dateLabel, startTime, endTime, timezone, deadline, now,
    ratio, full, countLabel, waitlist, chips, info, actions } = props;
  const accent = activityTint(icon === 'trophy' ? 'tournament' : icon === 'whistle' ? 'lesson' : 'event', th.mode, th.text);
  return <div style={{ ...activityVariables(th, accent), position: 'relative', overflow: 'hidden',
    background: th.bgElev, borderRadius: 20, boxShadow: th.shadow,
    padding: '14px 16px 12px', opacity: faded ? .72 : 1, minWidth: 0 }}>
    <CardStripe color={accent} />
    <AgendaCardHeader hideFooter icon={icon} accent={accent} tag={tag} title={title}
      dateLabel={dateLabel} startTime={startTime} endTime={endTime} timezone={timezone}
      deadline={deadline} now={now} ratio={null} places={{ text: '', urgent: false }} />
    <div style={{ background: th.surface2, borderTop: '1px solid ' + th.line, margin: '12px -16px -12px', padding: '9px 16px 12px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        {ratio != null && <span style={{ flex: '0 1 48px', minWidth: 24, height: 4, borderRadius: 999, background: th.surface2, boxShadow: 'inset 0 0 0 1px ' + th.lineStrong, overflow: 'hidden' }}>
          <span style={{ display: 'block', height: '100%', borderRadius: 999, width: Math.round(ratio * 100) + '%', background: faded ? th.textFaint : accent }} />
        </span>}
        <span style={{ fontFamily: th.fontUI, fontSize: 11.5, color: th.textMute }}>
          {countLabel}{waitlist ? <span style={{ color: faded ? th.textMute : th.danger }}> · {waitlist} en attente</span> : null}
        </span>
        {full && !faded && <span style={{ fontSize: 11, color: th.danger, fontWeight: 650 }}>Complet</span>}
        {(chips ?? []).filter(Boolean).map((c, i) => <span key={i} style={{ fontFamily: th.fontUI, fontSize: 11, borderRadius: 999, padding: '2px 8px', color: th.textMute, background: th.bgElev }}>{c}</span>)}
        {info}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>{actions}</div>
    </div>
  </div>;
}
