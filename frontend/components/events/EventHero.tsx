'use client';
import { ClubEventDetail, RefereeContact } from '@/lib/api';
import { contactLinks } from '@/lib/tournament/refereeContact';
import { KIND_LABEL } from '@/lib/events/events';
import { fillRatio, formatDateShortTimeRange, formatDateTimeShort, heroPlacesLabel } from '@/lib/tournament/tournament';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { agendaKindMeta } from '@/lib/agenda/calendar';
import { ActivityHero, ActivityFact } from '@/components/agenda/ActivityHero';

// Hero de la fiche event : le MÊME dessin que la fiche tournoi (`ActivityHero`, décision
// d'Emil du 2026-09-30), à la couleur des events dans l'agenda et SANS le liseré du haut.
// `multiSport` (club à ≥2 sports) → pill sport en tête.
export function EventHero({ event, now, multiSport = false, onContactOrganizer, contact }: {
  event: ClubEventDetail;
  now: Date | null;
  multiSport?: boolean;
  onContactOrganizer?: () => void;
  /** Canal servi par la route AUTHENTIFIÉE. `null`/absent = pas encore connu → on n'affiche rien. */
  contact?: RefereeContact | null;
}) {
  const { th } = useTheme();
  const tz = event.club.timezone;
  const priced = event.price != null && Number(event.price) > 0;
  const facts: ActivityFact[] = [
    { icon: 'calendar', label: event.endTime ? 'Horaire' : 'Début', value: formatDateShortTimeRange(event.startTime, event.endTime, tz) },
    { icon: 'clock', label: 'Clôture', value: formatDateTimeShort(event.registrationDeadline, tz) },
    ...(priced ? [{
      icon: 'euro' as const, label: 'Prix',
      value: `${Number(event.price)} € · ${event.requirePrepayment ? 'en ligne' : 'au club'}`,
    }] : []),
  ];

  return (
    <ActivityHero
      testId="agenda-hero"
      accent={agendaKindMeta('event', th.mode).color}
      pills={[
        ...(multiSport && event.sport ? [{ label: event.sport.name }] : []),
        { label: KIND_LABEL[event.kind], strong: true },
        ...(event.memberOnly ? [{ label: 'Réservé aux membres' }] : []),
      ]}
      strongIcon="star"
      deadline={event.registrationDeadline}
      now={now}
      title={event.name}
      clubName={event.club.name}
      startTime={event.startTime}
      timezone={tz}
      counter={
        (event.capacity != null ? `${event.confirmedCount}/${event.capacity} inscrits` : `${event.confirmedCount} inscrit${event.confirmedCount > 1 ? 's' : ''}`)
        + (event.waitlistCount > 0 ? ` · ${event.waitlistCount} en attente` : '')
      }
      places={heroPlacesLabel(event.confirmedCount, event.capacity)}
      ratio={fillRatio({ confirmedCount: event.confirmedCount, maxTeams: event.capacity })}
      facts={facts}
      // Nom seul dans le payload public : les coordonnées ne sortent que par la route
      // authentifiée. Icône `flag`, distincte du `whistle` du juge-arbitre : deux rôles, deux signes.
      host={event.organizer ? {
        icon: 'flag', label: 'Organisateur', name: event.organizer.name, links: contactLinks(contact),
        onContact: contact?.messaging ? onContactOrganizer : undefined,
      } : null}
    />
  );
}
