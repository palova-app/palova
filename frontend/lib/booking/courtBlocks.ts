/**
 * Le récap de la section « Terrains », côté formulaire.
 *
 * ⚠️ AUCUN calcul de fuseau ici. Les champs date-heure du formulaire sont déjà des chaînes
 * d'heure murale ("YYYY-MM-DDTHH:mm") : les jours se lisent en pur travail de chaînes, donc ce
 * module ne peut pas devenir le jumeau divergent de `hostDays` (backend). Le serveur reste
 * l'autorité — sa réponse rafraîchit la section.
 */

/** Garde-fou : au-delà, c'est une faute de saisie, pas une épreuve. */
export const MAX_LOCAL_DAYS = 366;

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})/;

/** Dates "YYYY-MM-DD" de `startLocal` à `endLocal`, incluses. Tableau vide si illisible. */
export function localDays(startLocal: string, endLocal: string | null): string[] {
  const a = DAY_RE.exec(startLocal ?? '');
  const b = DAY_RE.exec(endLocal ?? '');
  if (!a || !b) return [];

  // Arithmétique sur des dates PURES, à midi UTC : aucun changement d'heure ne peut décaler
  // un pas de 24 h, et aucun fuseau local du navigateur n'entre en jeu.
  const toUtc = (m: RegExpExecArray) => Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
  let cursor = toUtc(a);
  const last = toUtc(b);
  if (!Number.isFinite(cursor) || !Number.isFinite(last) || last < cursor) return [];

  const out: string[] = [];
  while (cursor <= last) {
    if (out.length >= MAX_LOCAL_DAYS) return [];
    out.push(new Date(cursor).toISOString().slice(0, 10));
    cursor += 24 * 60 * 60 * 1000;
  }
  return out;
}

/** « sam. 14 mars » — jour de semaine abrégé, jour, mois. */
function dayLabel(day: string, withMonth = true): string {
  const d = new Date(`${day}T12:00:00Z`);
  return new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short', day: 'numeric', ...(withMonth ? { month: 'long' } : {}), timeZone: 'UTC',
  }).format(d).replace(/\.$/, '');
}

/** « 9h », « 8h30 », « minuit » — l'écriture des heures du site. */
function hourLabel(hm: string): string {
  if (hm === '24:00') return 'minuit';
  const [h, m] = hm.split(':');
  return m === '00' ? `${Number(h)}h` : `${Number(h)}h${m}`;
}

/**
 * Ce qui va se passer, avant le clic : « 6 blocages · sam. 14 et dim. 15 mars, 9h → 18h ».
 * C'est ce récap qui rend l'action prévisible — sans lui, on coche à l'aveugle.
 */
export function blocksSummary(days: string[], courtCount: number, fromHm: string, toHm: string): string {
  const total = days.length * courtCount;
  if (total === 0) return 'Aucun terrain bloqué.';

  const when = days.length === 1
    ? dayLabel(days[0])
    : days.length === 2
      ? `${dayLabel(days[0], false)} et ${dayLabel(days[1])}`
      : `du ${dayLabel(days[0], false)} au ${dayLabel(days[days.length - 1])}`;

  const noun = total === 1 ? 'blocage' : 'blocages';
  return `${total} ${noun} · ${when}, ${hourLabel(fromHm)} → ${hourLabel(toHm)}`;
}

const WEEKDAY_NOUNS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

/** « mardi » — le nom du jour de semaine (1=lundi…7=dimanche, convention Luxon) en minuscules. */
export function weekdayNoun(weekday: number): string {
  return WEEKDAY_NOUNS[weekday - 1] ?? '';
}

/** « 30 juin 2026 » — une date "YYYY-MM-DD" en toutes lettres, sans jour de semaine. */
function longDate(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
}

/**
 * Le récap d'une série de blocage RÉCURRENTE — pas de jours à énumérer (contrairement à
 * `blocksSummary`) : le jour de semaine, la plage, et jusqu'à quand.
 */
export function recurringBlocksSummary(weekday: number, courtCount: number, fromHm: string, toHm: string, endDate: string): string {
  if (courtCount === 0) return 'Aucun terrain bloqué.';
  if (!endDate) return 'Choisissez une date de fin.';
  const noun = courtCount === 1 ? 'terrain' : 'terrains';
  return `${courtCount} ${noun} · chaque ${weekdayNoun(weekday)}, ${hourLabel(fromHm)} → ${hourLabel(toHm)}, jusqu’au ${longDate(endDate)}`;
}
