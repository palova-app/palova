import { clubAppUrl } from './links';

/**
 * « Ajouter à mon agenda » dans un mail : Google par lien, tous les autres (iPhone, Outlook…) par
 * un fichier .ics servi par `GET /api/tournaments/:id/agenda.ics`.
 * ⚠️ L'UID est celui de `buildAgendaICS` (frontend/lib/tournament/tournament.ts) : ajouté depuis la
 * page PUIS depuis le mail, le tournoi se met à jour dans l'agenda au lieu d'y figurer deux fois.
 */
export interface AgendaEntry { id: string; name: string; startTime: Date; endTime: Date | null; clubName: string; place: string; pageUrl: string }

/** Adresse d'un club sur une ligne, sans répéter la ville quand l'adresse la porte déjà. */
export function clubPlace(c: { address: string | null; city: string | null }): string {
  const known = c.city && c.address?.toLowerCase().includes(c.city.toLowerCase());
  return [c.address, known ? null : c.city].filter(Boolean).join(', ');
}

const DEFAULT_DURATION_MS = 2 * 3_600_000;
const utc = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** Fin d'une entrée : celle du tournoi si elle suit bien le début, sinon deux heures. */
function endOf(e: AgendaEntry): Date {
  return e.endTime && e.endTime > e.startTime ? e.endTime : new Date(e.startTime.getTime() + DEFAULT_DURATION_MS);
}

export function agendaVars(slug: string, e: AgendaEntry): { agenda_google: string; agenda_ics: string } {
  const google = new URLSearchParams({
    action: 'TEMPLATE', text: e.name, dates: `${utc(e.startTime)}/${utc(endOf(e))}`,
    location: e.place || e.clubName, details: e.pageUrl,
  });
  return {
    agenda_google: `https://calendar.google.com/calendar/render?${google}`,
    agenda_ics: clubAppUrl(slug, `/api/tournaments/${e.id}/agenda.ics?debut=${encodeURIComponent(e.startTime.toISOString())}`),
  };
}

const esc = (t: string) => t.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** RFC 5545 : 75 OCTETS par ligne au plus, sans couper un caractère accentué. */
function fold(line: string): string {
  let out = '', width = 0;
  for (const ch of line) {
    const w = Buffer.byteLength(ch);
    if (width + w > 73) { out += '\r\n '; width = 1; }
    out += ch; width += w;
  }
  return out;
}

export function buildIcs(e: AgendaEntry, now: Date): string {
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Palova//Agenda//FR', 'BEGIN:VEVENT',
    `UID:tournament-${e.id}@palova`, `DTSTAMP:${utc(now)}`,
    `DTSTART:${utc(e.startTime)}`, `DTEND:${utc(endOf(e))}`,
    `SUMMARY:${esc(e.name)}`, `LOCATION:${esc(e.place || e.clubName)}`, `DESCRIPTION:${esc(e.pageUrl)}`, `URL:${e.pageUrl}`,
    'END:VEVENT', 'END:VCALENDAR',
  ].map(fold).join('\r\n') + '\r\n';
}
