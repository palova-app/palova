'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { activityVariables } from '@/lib/theme/activityTheme';
import { ActivityDate } from '@/components/agenda/ActivityDate';
import { CardStripe } from '@/components/ui/atoms';
import { Icon, IconName } from '@/components/ui/Icon';

/** Carte agenda courte : mêmes couleurs et date que l'agenda complet, sur une seule ligne. */
export function AgendaMiniCard({ href, title, weekdayTime, startTime, timezone, kindIcon, kindLabel, accent, badge, countdown }: {
  href: string; title: string; weekdayTime: string; startTime: string; timezone: string;
  kindIcon: IconName; kindLabel: string; accent: string; badge?: string | null; countdown?: string | null;
}) {
  const { th } = useTheme();
  return <a href={href} aria-label={title + ' — ' + weekdayTime} className="pl-lift"
    style={{ ...activityVariables(th, accent), position: 'relative', overflow: 'hidden', display: 'flex',
      alignItems: 'center', gap: 11, minWidth: 0, padding: '9px 12px 9px 14px',
      textDecoration: 'none', color: th.text, background: th.bgElev, borderRadius: 16, boxShadow: th.shadow }}>
    <CardStripe color={accent} />
    <ActivityDate startTime={startTime} timezone={timezone} accent={accent} compact />
    <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
        <span title={kindLabel} aria-label={kindLabel}><Icon name={kindIcon} size={12} color={'var(--activity-ink)'} /></span>
        <span style={{ fontFamily: th.fontTitle, fontSize: 14, lineHeight: 1.25, fontWeight: 650,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</span>
        {badge && <span style={{ flex: 'none', maxWidth: 78, overflow: 'hidden', textOverflow: 'ellipsis',
          padding: '2px 6px', borderRadius: 999, fontSize: 9.5, color: 'var(--activity-ink)',
          background: th.surface2, whiteSpace: 'nowrap' }}>{badge}</span>}
        <Icon name="chevR" size={14} color={th.textFaint} style={{ marginLeft: 'auto', flexShrink: 0 }} />
      </span>
      <span style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0, paddingLeft: 17 }}>
        <span style={{ fontFamily: th.fontUI, fontSize: 11.5, lineHeight: 1.3, color: th.textMute,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{weekdayTime}</span>
        {countdown && <span style={{ flexShrink: 0, fontFamily: th.fontUI, fontSize: 10, fontWeight: 650, color: 'var(--activity-ink)' }}>{countdown}</span>}
      </span>
    </span>
  </a>;
}
