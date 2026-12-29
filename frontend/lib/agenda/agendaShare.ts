import { GENDER_LABEL, KIND_LABEL } from '@/lib/events/events';
import { heroPlacesLabel } from '@/lib/tournament/tournament';
import type { ClubEventKind, TournamentGender } from '@/lib/api';

// Partage d'un tournoi / d'un event : URL versionnée par l'état + texte enrichi.
// Patron : lib/matchShare.ts. L'URL porte ?s=<cardVersion> pour que WhatsApp (qui fige
// l'aperçu PAR URL) re-crawle à chaque partage d'un nouvel état — les vieux messages gardent
// l'aperçu de l'époque.
//
// ⚠️ Les fiches tournoi/event sont INDEXABLES (contrairement à /parties, en noindex) : le
// paramètre ?s= fabriquerait des doublons pour Google, sauf que generateMetadata pose déjà un
// `canonical` SANS paramètre, qui les absorbe. Ne pas retirer ce canonical.

interface Versioned { id: string; cardVersion?: string | null }

function versioned(origin: string, segment: string, item: Versioned): string {
  const v = item.cardVersion ? `?s=${item.cardVersion}` : '';
  return `${origin}/${segment}/${item.id}${v}`;
}

/** URL à partager pour un tournoi (versionnée par l'état). */
export function tournamentShareUrl(origin: string, t: Versioned): string {
  return versioned(origin, 'tournois', t);
}

/** URL à partager pour un event (versionnée par l'état). */
export function eventShareUrl(origin: string, e: Versioned): string {
  return versioned(origin, 'events', e);
}

function whenLabel(startIso: string, timezone: string): string {
  return new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: timezone,
  }).format(new Date(startIso));
}

/** 2ᵉ ligne : la clôture, seulement si elle est encore devant — annoncer une clôture passée
 * est pire que se taire. */
function deadlineLine(deadlineIso: string, timezone: string, now: Date): string | null {
  if (new Date(deadlineIso) <= now) return null;
  const label = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long', day: 'numeric', month: 'long', timeZone: timezone,
  }).format(new Date(deadlineIso));
  return `Inscriptions jusqu'au ${label}`;
}

function compose(parts: Array<string | null | undefined>, deadline: string | null): string {
  const summary = parts.filter(Boolean).join(' · ');
  return deadline ? `${summary}\n${deadline}` : summary;
}

/** Texte de partage d'un tournoi (canaux sans aperçu riche : SMS…). */
export function tournamentShareText(
  t: {
    startTime: string;
    registrationDeadline: string;
    category: string;
    gender: TournamentGender;
    maxTeams: number | null;
    confirmedCount: number;
  },
  clubName: string | null,
  timezone: string,
  now: Date = new Date(),
): string {
  const places = heroPlacesLabel(t.confirmedCount, t.maxTeams);
  return compose(
    [whenLabel(t.startTime, timezone), t.category, GENDER_LABEL[t.gender], places?.text, clubName],
    deadlineLine(t.registrationDeadline, timezone, now),
  );
}

/** Texte de partage d'un event. Porte son TYPE (Mêlée, Stage…), pas une catégorie. */
export function eventShareText(
  e: {
    startTime: string;
    registrationDeadline: string;
    kind: ClubEventKind;
    capacity: number | null;
    confirmedCount: number;
  },
  clubName: string | null,
  timezone: string,
  now: Date = new Date(),
): string {
  const places = heroPlacesLabel(e.confirmedCount, e.capacity);
  return compose(
    [whenLabel(e.startTime, timezone), KIND_LABEL[e.kind], places?.text, clubName],
    deadlineLine(e.registrationDeadline, timezone, now),
  );
}
