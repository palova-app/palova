'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { activityVariables } from '@/lib/theme/activityTheme';
import { ActivityDate } from '@/components/agenda/ActivityDate';
import { Icon, IconName } from '@/components/ui/Icon';
import { deadlineCountdown, formatDateShortTimeRange, formatHourRange } from '@/lib/tournament/tournament';

export interface AgendaCardHeaderProps {
  icon: IconName;              // trophy (compétition) / bolt (animation) / whistle-user (cours)
  accent: string;              // teinte du type : liseré (posé par la coquille), icône, tag
  tag: string;                 // « P500 · Messieurs » / « Mêlée »
  title: string;
  hideFooter?: boolean;
  startTime?: string;
  endTime?: string | null;
  timezone?: string;
  dateLabel: string;           // « jeudi 9 juillet · 14h01 »
  /** ISO — compte à rebours. Absent/null = pas de chip (échéance passée ou sans objet). */
  deadline?: string | null;
  now: Date | null;            // null avant le mount (hydration-safe)
  ratio: number | null;        // remplissage 0..1, null = pas de jauge
  places: { text: string; urgent: boolean };
  /** « 40 € » — chiffre vedette display à droite de la ligne de date. */
  price?: string | null;
  extra?: string | null;       // « Membres » / « Coach : … » — suffixe de la ligne de date
  subtitle?: string | null;    // « Club · Ville · 8 km » — ligne secondaire (calendrier national)
  sportLabel?: string | null;  // « Tennis » — chip sport (vue multi-sport / multi-club) ; null = masqué
}


/** Corps compact partagé, également valide dans une carte bouton. */
export function AgendaCardHeader({
  hideFooter, icon, accent, tag, title, dateLabel, startTime, endTime, timezone, deadline, now,
  ratio, places, price, extra, subtitle, sportLabel,
}: AgendaCardHeaderProps) {
  const { th } = useTheme();
  const countdown = deadline && now ? deadlineCountdown(deadline, now) : null;
  const closed = !!(deadline && now && new Date(deadline) <= now);
  const tz = timezone ?? 'Europe/Paris';
  const day = (iso: string) => new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone: tz,
  }).format(new Date(iso));
  const timeLabel = startTime ? endTime && day(startTime) !== day(endTime)
    ? formatDateShortTimeRange(startTime, endTime, tz) : formatHourRange(startTime, endTime, tz)
    : dateLabel;
  return <span style={{ ...activityVariables(th, accent), flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', fontFamily: th.fontUI }}>
    <span style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '5px 8px', marginBottom: 10, minHeight: 18 }}>
      <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', color: 'var(--activity-ink)', fontSize: 10.5, fontWeight: 750, letterSpacing: .6, textTransform: 'uppercase' }}>
        <Icon name={icon} size={13} />{tag}
      </span>
      {sportLabel && <span data-testid="sport-badge" style={{ fontSize: 10, padding: '1px 7px', borderRadius: 999, background: th.surface2, color: th.textMute }}>{sportLabel}</span>}
      {closed ? <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 9px', borderRadius: 999, background: 'var(--activity-soft-bg)', color: 'var(--activity-soft-ink)', fontSize: 10.5, fontWeight: 700 }}>
        <Icon name="lock" size={11} />Inscriptions closes
      </span> : countdown && <span style={{ marginLeft: 'auto', fontSize: 10.5, color: countdown.urgent ? th.danger : th.textMute }}>{countdown.text}</span>}
    </span>
    <span style={{ display: 'flex', alignItems: 'flex-start', gap: 13, flex: 1, minWidth: 0 }}>
      {startTime && <ActivityDate startTime={startTime} timezone={tz} accent={accent} />}
      <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, gap: 5 }}>
        <span style={{ fontFamily: th.fontTitle, fontSize: 17.5, fontWeight: 600, lineHeight: 1.28, letterSpacing: -.3, color: th.text, overflowWrap: 'anywhere' }}>{title}</span>
        <span style={{ fontSize: 12, lineHeight: 1.5, color: th.textMute }}>{timeLabel}{extra ? [' · ', extra].join('') : ''}</span>
        {subtitle && <span style={{ fontSize: 11.5, lineHeight: 1.5, color: th.textMute }}>{subtitle}</span>}
      </span>
    </span>
    {!hideFooter && <span style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '12px -16px -12px', padding: '9px 16px 12px', minHeight: 45, boxSizing: 'border-box', borderTop: '1px solid ' + th.line, background: th.surface2 }}>
      {ratio != null && <span style={{ flex: '0 1 48px', minWidth: 24, height: 4, borderRadius: 999, background: th.surface2, boxShadow: 'inset 0 0 0 1px ' + th.lineStrong, overflow: 'hidden' }}>
        <span data-testid="card-fill" style={{ display: 'block', height: '100%', borderRadius: 999, background: places.urgent ? th.danger : accent, width: now ? Math.round(ratio * 100) + '%' : 0 }} />
      </span>}
      <span style={{ flex: 1, fontSize: 11.5, lineHeight: 1.4, color: places.urgent ? th.danger : th.textMute }}>{places.text}</span>
      {price && <span style={{ fontSize: 15, fontWeight: 700, color: th.text, whiteSpace: 'nowrap' }}>{price}</span>}
    </span>}
  </span>;
}
