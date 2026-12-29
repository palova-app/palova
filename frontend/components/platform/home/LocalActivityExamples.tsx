'use client';
import { useEffect, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { AgendaMiniCard } from '@/components/agenda/AgendaMiniCard';
import { SectionHeader } from '@/components/platform/home/SectionHeader';
import { activityTint, activityVariables } from '@/lib/theme/activityTheme';
import { CardStripe } from '@/components/ui/atoms';
import { Icon } from '@/components/ui/Icon';

const EXAMPLES = [
  { kind: 'tournament', icon: 'trophy', label: 'Tournoi | P250', title: 'Americano du week-end', hour: 10, href: '/tournois' },
  { kind: 'lesson', icon: 'whistle', label: 'Cours | Collectif', title: 'Cours collectif du mercredi', hour: 19, href: '/events' },
  { kind: 'event', icon: 'bolt', label: 'Animation', title: 'Mêlée du mardi soir', hour: 20, href: '/events' },
] as const;

/** Exemples visuels en développement, pour prévisualiser les vignettes depuis l'accueil local. */
export function LocalActivityExamples() {
  const { th } = useTheme();
  const [today, setToday] = useState<Date | null>(null);
  useEffect(() => {
    if (process.env.NODE_ENV === 'development') setToday(new Date());
  }, []);
  if (!today) return null;

  return <section style={{ padding: '24px 20px 0' }}>
    <SectionHeader kicker="Exemples locaux : activites, club et partie ouverte" />
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 320px))', gap: 10 }}>
      {EXAMPLES.map((item, index) => {
        const start = new Date(today);
        const targetWeekday = [6, 3, 2][index]; // samedi, mercredi, mardi
        const daysUntil = (targetWeekday - today.getDay() + 7) % 7 || 7;
        start.setDate(today.getDate() + daysUntil);
        start.setHours(item.hour, 0, 0, 0);
        const startTime = start.toISOString();
        const weekdayTime = new Intl.DateTimeFormat('fr-FR', {
          weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris',
        }).format(start).replace(':', 'h');
        return <AgendaMiniCard key={item.kind} href={item.href} title={item.title}
          weekdayTime={weekdayTime} startTime={startTime} timezone="Europe/Paris"
          kindIcon={item.icon} kindLabel={item.label}
          accent={activityTint(item.kind, th.mode, th.text)} />;
      })}
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 320px))', gap: 10, marginTop: 10 }}>
      <a href="/clubs" className="pl-lift" style={{ ...activityVariables(th, '#267f8c'), position: 'relative', overflow: 'hidden', display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, padding: '11px 13px 11px 15px', textDecoration: 'none', color: th.text, background: th.bgElev, borderRadius: 16, boxShadow: th.shadow }}>
        <CardStripe color="#267f8c" />
        <span style={{ width: 42, height: 42, borderRadius: 13, flexShrink: 0, display: 'grid', placeItems: 'center', background: 'var(--activity-soft-bg)', color: 'var(--activity-soft-ink)', fontFamily: th.fontTitle, fontWeight: 800, fontSize: 13 }}>PA</span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontFamily: th.fontUI, fontSize: 10.5, fontWeight: 800, letterSpacing: .6, textTransform: 'uppercase', color: 'var(--activity-ink)' }}><Icon name="home" size={12} color="var(--activity-ink)" /> Club</span>
          <span style={{ display: 'block', marginTop: 3, fontFamily: th.fontTitle, fontSize: 14, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Padel Arena Paris</span>
          <span style={{ display: 'block', marginTop: 2, fontFamily: th.fontUI, fontSize: 11.5, color: th.textMute }}>Paris - Padel - 6 terrains</span>
        </span>
        <Icon name="chevR" size={14} color={th.textFaint} />
      </a>
      <LocalOpenMatchExample th={th} today={today} />
    </div>
  </section>;
}

function LocalOpenMatchExample({ th, today }: { th: ReturnType<typeof useTheme>['th']; today: Date }) {
  const accent = '#267f8c';
  const start = new Date(today);
  start.setDate(today.getDate() + ((5 - today.getDay() + 7) % 7 || 7));
  start.setHours(18, 30, 0, 0);
  const when = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }).format(start).replace(':', 'h');
  return <a href="/parties" className="pl-lift" style={{ ...activityVariables(th, accent), position: 'relative', overflow: 'hidden', display: 'flex', alignItems: 'center', gap: 11, minWidth: 0, padding: '9px 12px 9px 14px', textDecoration: 'none', color: th.text, background: th.bgElev, borderRadius: 16, boxShadow: th.shadow }}>
    <CardStripe color={accent} />
    <span style={{ width: 36, height: 36, borderRadius: 11, flexShrink: 0, display: 'grid', placeItems: 'center', background: 'var(--activity-soft-bg)', color: 'var(--activity-soft-ink)' }}><Icon name="calendar" size={16} color="var(--activity-soft-ink)" /></span>
    <span style={{ flex: 1, minWidth: 0 }}>
      <span style={{ display: 'block', fontFamily: th.fontUI, fontSize: 10.5, fontWeight: 800, letterSpacing: .55, textTransform: 'uppercase', color: 'var(--activity-ink)' }}>Partie ouverte</span>
      <span style={{ display: 'block', marginTop: 3, fontFamily: th.fontTitle, fontSize: 14, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Padel Arena Paris - Piste 2</span>
      <span style={{ display: 'block', marginTop: 2, fontFamily: th.fontUI, fontSize: 11.5, color: th.textMute }}>{when} - 2 places</span>
    </span>
    <Icon name="chevR" size={14} color={th.textFaint} />
  </a>;
}
