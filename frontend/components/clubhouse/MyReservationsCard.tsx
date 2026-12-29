'use client';
import { AgendaListItem, agendaItemClub, agendaKey, agendaKindMeta } from '@/lib/agenda/calendar';
import { agendaItemHeading, agendaDateParts, agendaKindIcon } from '@/lib/club/monPalova';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { AgendaMiniCard } from '@/components/agenda/AgendaMiniCard';
import { AgendaRail } from '@/components/agenda/AgendaRail';
import { SectionHeader } from '@/components/platform/home/SectionHeader';

export function MyReservationsCard({ items }: { items: AgendaListItem[] }) {
  const { th } = useTheme();
  if (!items.length) return null;
  return <section><SectionHeader kicker="Votre agenda" />
    <AgendaRail desktopColumns="320px" mobileColumns="280px" desktopRows={1} prevLabel="Agenda précédent" nextLabel="Agenda suivant">
      {items.map((item) => {
        const { title, href } = agendaItemHeading(item);
        const { weekdayTime } = agendaDateParts(item);
        const activity = agendaKindMeta(item.kind, th.mode);
        return <AgendaMiniCard key={agendaKey(item)} href={href} title={title}
          weekdayTime={weekdayTime} startTime={item.start} timezone={agendaItemClub(item).timezone}
          kindIcon={agendaKindIcon(item.kind)} kindLabel={activity.label} accent={activity.color} />;
      })}
    </AgendaRail>
  </section>;
}
