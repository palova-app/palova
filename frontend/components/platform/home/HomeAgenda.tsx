'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { AgendaMiniCard } from '@/components/agenda/AgendaMiniCard';
import { AgendaRail } from '@/components/agenda/AgendaRail';
import { SectionHeader } from '@/components/platform/home/SectionHeader';
import { AgendaListItem, agendaItemClub, agendaKey, agendaKindMeta, clubMarker } from '@/lib/agenda/calendar';
import { agendaItemHeading, agendaDateParts, agendaKindIcon, startsInLabel } from '@/lib/club/monPalova';

export function HomeAgenda({ items, now }: { items: AgendaListItem[]; now?: number | null }) {
  const { th } = useTheme();
  if (!items.length) return null;
  return <section><SectionHeader kicker="Votre agenda · tous clubs" />
    <AgendaRail desktopColumns="320px" mobileColumns="280px" desktopRows={1} prevLabel="Agenda précédent" nextLabel="Agenda suivant">
      {items.map((item, i) => {
        const marker = clubMarker(agendaItemClub(item), null);
        const activity = agendaKindMeta(item.kind, th.mode);
        const accent = item.kind === 'reservation' ? (marker?.accent ?? activity.color) : activity.color;
        const heading = agendaItemHeading(item);
        const { weekdayTime } = agendaDateParts(item);
        const countdown = i === 0 && now != null ? startsInLabel(item.start, new Date(now)) : null;
        return <AgendaMiniCard key={agendaKey(item)} href={heading.href} title={heading.title}
          weekdayTime={weekdayTime} startTime={item.start} timezone={agendaItemClub(item).timezone}
          kindIcon={agendaKindIcon(item.kind)} kindLabel={activity.label} accent={accent}
          badge={marker?.name} countdown={countdown} />;
      })}
    </AgendaRail>
  </section>;
}
