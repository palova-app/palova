'use client';
import { RefereeContact, TournamentDetail } from '@/lib/api';
import { fillRatio, formatDateShortTimeRange, formatDateTimeShort, heroPlacesLabel } from '@/lib/tournament/tournament';
import { contactLinks } from '@/lib/tournament/refereeContact';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { agendaKindMeta } from '@/lib/agenda/calendar';
import { ActivityHero, ActivityFact } from '@/components/agenda/ActivityHero';
import { CalendarAction } from './ShareActions';
import { formatLabel } from '@/lib/tournament/scoreFormat';

const GENDER_LABEL: Record<string, string> = { MEN: 'Messieurs', WOMEN: 'Dames', MIXED: 'Mixte' };

/** Bandeau public : identité, date dans le fuseau du club, capacité et informations pratiques.
 *  Le dessin est celui de TOUTES les activités (`ActivityHero`) ; le tournoi seul garde le liseré. */
export function TournamentHero({ t, now, multiSport = false, onContactReferee, contact, live }: {
  t: TournamentDetail;
  now: Date | null;
  multiSport?: boolean;
  onContactReferee?: () => void;
  /** Canaux servis par la route authentifiée ; aucun moyen de contact avant leur chargement. */
  contact?: RefereeContact | null;
  live?: string | null;
}) {
  const { th } = useTheme();
  // Même couleur que le liseré des cartes tournoi dans l'agenda.
  const sig = agendaKindMeta('tournament', th.mode).color;
  const tz = t.club.timezone;
  const counter =
    (t.maxTeams != null ? `${t.confirmedCount}/${t.maxTeams} binômes` : `${t.confirmedCount} binôme${t.confirmedCount > 1 ? 's' : ''}`)
    + (t.waitlistCount > 0 ? ` · ${t.waitlistCount} en attente` : '');

  const facts: ActivityFact[] = [
    { icon: 'calendar', label: t.endTime ? 'Horaire' : 'Début', value: formatDateShortTimeRange(t.startTime, t.endTime, tz) },
    { icon: 'clock', label: 'Clôture', value: formatDateTimeShort(t.registrationDeadline, tz) },
    ...(t.entryFee ? [{ icon: 'euro' as const, label: 'Inscription', value: `${t.entryFee} € / binôme` }] : []),
    ...(t.scoreFormat ? [{ icon: 'info' as const, label: 'Format', value: formatLabel(t.scoreFormat) }] : []),
  ];

  return (
    <ActivityHero
      accent={sig}
      stripe
      pills={[
        ...(multiSport ? [{ label: t.clubSport.sport.name }] : []),
        { label: t.category, strong: true },
        { label: GENDER_LABEL[t.gender] ?? t.gender },
        ...(t.gender === 'MEN' && t.openToWomen ? [{ label: 'Ouvert aux femmes' }] : []),
      ]}
      strongIcon="trophy"
      live={live}
      deadline={t.registrationDeadline}
      now={now}
      title={t.name}
      clubName={t.club.name}
      startTime={t.startTime}
      timezone={tz}
      dateAction={<CalendarAction item={t} />}
      counter={counter}
      places={heroPlacesLabel(t.confirmedCount, t.maxTeams)}
      ratio={fillRatio(t)}
      facts={facts}
      host={t.referee ? {
        icon: 'whistle', label: 'Juge-arbitre', name: t.referee.name, links: contactLinks(contact),
        onContact: contact?.messaging ? onContactReferee : undefined,
      } : null}
    />
  );
}
