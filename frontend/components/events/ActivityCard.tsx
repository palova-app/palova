'use client';

import type { CSSProperties } from 'react';
import Link from 'next/link';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { AgendaItem, eventPlacesLabel, GENDER_LABEL, KIND_LABEL } from '@/lib/events/events';
import { tournamentPlacesLabel } from '@/lib/club/clubhouse';
import { ActivityDate } from '@/components/agenda/ActivityDate';
import { activityTint, activityVariables } from '@/lib/theme/activityTheme';
import { deadlineCountdown, fillRatio, formatDateShortTimeRange, formatHourRange } from '@/lib/tournament/tournament';
import { fillRatioLesson, lessonKindLabel } from '@/lib/events/lessons';
import { cardStyle } from '@/components/clubhouse/SectionHeader';
import { CardStripe } from '@/components/ui/atoms';
import { Icon, IconName } from '@/components/ui/Icon';

const money = (value: string | null): string | null => {
  if (value == null || !Number.isFinite(Number(value))) return null;
  return Number(value) === 0 ? 'Gratuit' : new Intl.NumberFormat('fr-FR', {
    style: 'currency', currency: 'EUR', maximumFractionDigits: 2,
  }).format(Number(value));
};

function presentation(item: AgendaItem) {
  if (item.source === 'tournament') {
    const t = item.tournament;
    return {
      id: t.id, href: `/tournois/${t.id}`, title: t.name, label: 'Tournoi',
      detail: `${t.category} · ${GENDER_LABEL[t.gender]}`,
      icon: 'trophy' as IconName, deadline: t.registrationDeadline,
      ratio: fillRatio(t), places: tournamentPlacesLabel(t), price: money(t.entryFee),
      coach: null, memberOnly: false, sport: t.sport?.name,
    };
  }
  if (item.source === 'event') {
    const e = item.event;
    return {
      id: e.id, href: `/events/${e.id}`, title: e.name, label: KIND_LABEL[e.kind],
      detail: null, icon: (e.kind === 'SOIREE' ? 'cup' : 'bolt') as IconName,
      deadline: e.registrationDeadline,
      ratio: fillRatio({ confirmedCount: e.confirmedCount, maxTeams: e.capacity }),
      places: eventPlacesLabel(e), price: money(e.price),
      coach: null, memberOnly: e.memberOnly, sport: e.sport?.name,
    };
  }
  const l = item.lesson;
  const full = l.confirmedCount >= l.capacity;
  return {
    id: l.id, href: `/cours/${l.id}`, title: l.series?.title || 'Cours',
    label: 'Cours', detail: lessonKindLabel(l.lessonKind),
    icon: 'whistle' as IconName, deadline: null,
    ratio: fillRatioLesson(l.confirmedCount, l.capacity),
    places: { text: full ? 'Complet' : `${l.confirmedCount} / ${l.capacity} inscrits`, urgent: false },
    price: null, coach: l.coach.name, memberOnly: false, sport: l.sport?.name,
  };
}

export function ActivityCard({ item, timezone, now, showSport }: {
  item: AgendaItem;
  timezone: string;
  now: Date | null;
  showSport: boolean;
}) {
  const { th } = useTheme();
  const data = presentation(item);
  const dayFormatter = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone: timezone,
  });
  const multiDay = item.endTime && dayFormatter.format(new Date(item.startTime)) !== dayFormatter.format(new Date(item.endTime));
  const timeLabel = multiDay
    ? formatDateShortTimeRange(item.startTime, item.endTime, timezone)
    : formatHourRange(item.startTime, item.endTime, timezone);
  const countdown = now && data.deadline ? deadlineCountdown(data.deadline, now) : null;
  const closed = !!(now && data.deadline && new Date(data.deadline) <= now);
  const full = data.ratio != null && data.ratio >= 1;
  const urgent = !closed && !full && data.places.urgent;
  const titleId = `activity-${item.source}-${data.id}`;
  // Repères de la page Activités : bleu / abricot / turquoise sur le même fond du club.
  // Le type reste écrit et illustré ; la couleur ne porte jamais seule l'information.
  const accent = activityTint(item.source, th.mode, th.text);
  const style = { ...cardStyle(th), background: th.bgElev, ...activityVariables(th, accent) } as CSSProperties;

  return (
    <Link href={data.href} prefetch={false} aria-labelledby={titleId} className="ev-card" style={style}>
      <CardStripe color={accent} />
      <div className="ev-card-eyebrow">
        <span className="ev-category"><Icon name={data.icon} size={13} />{data.label}</span>
        {data.detail && <span className="ev-category-detail">{data.detail}</span>}
        {showSport && data.sport && <span className="ev-sport">{data.sport}</span>}
        {closed ? <span className="ev-deadline">Inscriptions closes</span> : countdown ? (
          <span className={`ev-deadline${countdown.urgent ? ' is-urgent' : ''}`}>
            Clôture · {countdown.text}
          </span>
        ) : null}
      </div>

      <div className="ev-card-main">
        <ActivityDate startTime={item.startTime} timezone={timezone} accent={accent} />
        <div className="ev-card-copy">
          <h3 id={titleId} className="ev-card-title">{data.title}</h3>
          <p className="ev-card-time"><Icon name="clock" size={12} /><span>{timeLabel}</span></p>
          {data.coach && <p className="ev-card-extra"><Icon name="user" size={12} />Avec {data.coach}</p>}
          {data.memberOnly && <p className="ev-card-extra"><Icon name="lock" size={12} />Réservé aux membres</p>}
        </div>
      </div>

      <div className="ev-card-footer">
        <div className={`ev-availability${urgent ? ' is-urgent' : ''}`}>
          {data.ratio != null && <span className="ev-gauge" aria-hidden="true">
            <span style={{ width: `${Math.round(data.ratio * 100)}%` }} />
          </span>}
          <span className="ev-places">{data.places.text}</span>
        </div>
        {data.price && <span className="ev-price">{data.price}</span>}
        <span className="ev-card-arrow" aria-hidden="true"><Icon name="arrowR" size={15} /></span>
      </div>
    </Link>
  );
}
