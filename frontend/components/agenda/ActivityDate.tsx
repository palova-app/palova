'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { activityVariables } from '@/lib/theme/activityTheme';

/** Le jour affiché est toujours celui du club. */
export function ActivityDate({ startTime, timezone, accent, compact = false }: {
  startTime: string; timezone: string; accent: string; compact?: boolean;
}) {
  const { th } = useTheme();
  const date = new Date(startTime);
  const parts = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short', day: '2-digit', month: 'short', timeZone: timezone,
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)?.value ?? '';
  const small = { textTransform: 'uppercase' as const, fontSize: 9, fontWeight: 750, letterSpacing: .8, lineHeight: 1.4 };
  return <time dateTime={startTime} aria-label={new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'full', timeZone: timezone,
  }).format(date)} style={{
    ...activityVariables(th, accent), display: 'flex', flexDirection: 'column', alignItems: 'center',
    justifyContent: 'center', flex: compact ? '0 0 48px' : '0 0 60px', width: compact ? 48 : 60, minHeight: compact ? 48 : 76, boxSizing: 'border-box',
    padding: compact ? '5px 4px' : '8px 5px', borderRadius: 12, fontFamily: th.fontUI, fontVariantNumeric: 'tabular-nums',
    background: 'var(--activity-date-bg)', color: 'var(--activity-date-ink)',
  }}>
    {!compact && <span style={small}>{part('weekday').replace('.', '')}</span>}
    <span style={{ fontSize: compact ? 20 : 31, fontWeight: 650, lineHeight: 1.05, letterSpacing: -1 }}>{part('day')}</span>
    <span style={{ ...small, fontSize: compact ? 8 : 9, letterSpacing: compact ? .55 : .8 }}>{part('month')}</span>
  </time>;
}
