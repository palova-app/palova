import type { MatchAlert } from '@/lib/api';
import { fmtLevel } from '@/lib/level/levelMatch';

// Repères de la grille d'alerte : les heures pleines, de l'ouverture à la fermeture. Une
// alerte n'a pas besoin de la finesse d'un créneau (30 min) : on borne des heures de DÉBUT,
// et un créneau de 18h30 est retenu par une bande 18h→19h.
//
// ⚠️ Ces deux constantes ne sont plus que le REPLI : les bornes réelles sont calculées par le
// serveur et servies dans `ClubDetail.alertHours`. Figées, elles rendaient inatteignable tout
// créneau hors de 8h–23h — un club qui ouvre à 7h voyait la feuille pré-remplir « 8h → 9h »,
// l'alerte partait et ne sonnait JAMAIS, sans que rien à l'écran l'explique. Même classe de
// silence que la règle de contenance, abandonnée le 2026-08-09 : la fenêtre était juste, mais
// on ne pouvait pas la viser.
export const ALERT_OPEN_HOUR = 8;
export const ALERT_CLOSE_HOUR = 23;

/** Bornes (heures pleines) de la grille de repères d'une feuille d'alerte. */
export interface AlertHourBounds { open: number; close: number }

export const DEFAULT_ALERT_BOUNDS: AlertHourBounds = { open: ALERT_OPEN_HOUR, close: ALERT_CLOSE_HOUR };

/**
 * Assainit les bornes servies par l'API (`ClubDetail.alertHours`).
 *
 * ⚠️ Le CALCUL, lui, vit côté serveur (`services/openingHours.alertHourBounds`) : le client ne
 * voit ni les horaires propres à un terrain détaché, ni le repli sur les heures entières
 * historiques — le refaire ici serait inerte sur une base migrée mais pas encore remplie.
 * Cette fonction ne fait que garantir une grille utilisable : champ absent (payload partiel,
 * client déployé avant le serveur) ou valeurs aberrantes → repli, jamais une grille vide.
 */
export function alertHourBounds(hours: AlertHourBounds | null | undefined): AlertHourBounds {
  if (!Number.isInteger(hours?.open) || !Number.isInteger(hours?.close)) return DEFAULT_ALERT_BOUNDS;
  const open = Math.min(ALERT_CLOSE_HOUR - 1, Math.max(0, hours!.open));
  const close = Math.min(ALERT_CLOSE_HOUR, Math.max(open + 1, hours!.close));
  return { open, close };
}

/** Repères horaires de la grille, bornes comprises. */
export function alertMarks(bounds: AlertHourBounds = DEFAULT_ALERT_BOUNDS): string[] {
  return Array.from(
    { length: bounds.close - bounds.open + 1 },
    (_, i) => `${String(bounds.open + i).padStart(2, '0')}:00`,
  );
}

/** Grille par défaut (club sans horaires réglés). Conservée pour les appelants sans club. */
export const ALERT_MARKS: string[] = alertMarks();

// Parties/heures d'un instant UTC dans un fuseau donné (sans luxon — Intl seul). Exportée :
// réutilisée telle quelle par lib/match/partiesWhen.ts (filtre « Quand » de /parties) pour ne
// jamais dupliquer ce calcul.
export function localParts(iso: string, tz: string): { date: string; hm: string } {
  const d = new Date(iso);
  const date = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: tz }).format(d);
  const hm = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz }).format(d);
  return { date, hm };
}

/**
 * Fenêtre d'alerte pré-remplie à partir d'un créneau : l'heure pleine de son DÉBUT, et
 * l'heure suivante. Partagée par les deux feuilles d'alerte (créneau et partie), qui
 * appliquent la même règle depuis le 2026-08-09 — l'objet est retenu s'il **commence** dans
 * la fenêtre, donc « 18h → 19h » désigne exactement le créneau de 18h, quelle que soit sa durée.
 *
 * ⚠️ Remplace un élargissement de ±1 h, hérité de la règle de contenance : pour un créneau de
 * 18h il produisait « 17h → 21h », exact mais incompréhensible à l'écran.
 */
export function alertWindowForSlot(
  startIso: string, tz: string, bounds: AlertHourBounds = DEFAULT_ALERT_BOUNDS,
): { date: string; from: string; to: string } {
  const { date, hm } = localParts(new Date(startIso).toISOString(), tz);
  const pad = (h: number) => `${String(h).padStart(2, '0')}:00`;
  // Bornes de la grille : au dernier repère il n'y a plus d'heure suivante à proposer.
  const h = Math.min(Math.max(Number(hm.slice(0, 2)), bounds.open), bounds.close - 1);
  return { date, from: pad(h), to: pad(h + 1) };
}

/** Jour courant 'YYYY-MM-DD' dans le fuseau du club (pré-remplissage + grisage des heures passées). */
export function todayInTz(tz: string): string {
  return localParts(new Date().toISOString(), tz).date;
}

/** Heure courante 'HH:MM' dans le fuseau du club. */
export function nowHmInTz(tz: string): string {
  return localParts(new Date().toISOString(), tz).hm;
}

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const fromMin = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:00`;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/**
 * Aligne une fenêtre quelconque sur les repères de la grille : début arrondi vers le BAS,
 * fin vers le HAUT (la fenêtre ne rétrécit jamais), le tout borné à la grille du club
 * (`alertHourBounds`, repli 8h–23h). Garantit toujours au moins une heure entre les bornes.
 */
export function snapAlertWindow(
  from: string, to: string, bounds: AlertHourBounds = DEFAULT_ALERT_BOUNDS,
): { from: string; to: string } {
  const lo = bounds.open * 60;
  const hi = bounds.close * 60;
  let a = Math.floor(clamp(toMin(from), lo, hi) / 60) * 60;
  let b = Math.ceil(clamp(toMin(to), lo, hi) / 60) * 60;
  if (b <= a) b = a + 60;
  if (b > hi) { b = hi; a = b - 60; }
  return { from: fromMin(a), to: fromMin(b) };
}

/**
 * Résout un tap sur la grille de repères : 1ᵉʳ tap = ancre (`pending`), 2ᵉ tap = autre borne
 * (ordre libre, la plage se remplit en bande) ; deux fois le même repère = fenêtre d'une
 * heure — plutôt qu'un cul-de-sac silencieux. Extrait le 2026-09-01 de `MatchAlertSheet` et
 * `SlotAlertSheet`, qui en portaient chacune une copie identique (même famille de piège que
 * les « DEUX grilles jumelles » des horaires) : un 3ᵉ exemplaire allait naître avec le filtre
 * « Quand » de /parties.
 */
export function pickHourMark(
  mark: string, pending: string | null, from: string, to: string, bounds: AlertHourBounds,
): { from: string; to: string; pending: string | null } {
  if (pending === null) return { from, to, pending: mark };
  const w = mark === pending ? snapAlertWindow(mark, mark, bounds)
    : mark < pending ? { from: mark, to: pending } : { from: pending, to: mark };
  return { from: w.from, to: w.to, pending: null };
}

// Jours de la semaine, convention Luxon (1=lundi … 7=dimanche) — DateTime.weekday la renvoie
// directement côté backend ; le frontend s'aligne pour ne jamais avoir à convertir.
export const WEEKDAY_SHORT: Record<number, string> = { 1: 'Lun.', 2: 'Mar.', 3: 'Mer.', 4: 'Jeu.', 5: 'Ven.', 6: 'Sam.', 7: 'Dim.' };
export const WEEKDAY_FULL: Record<number, string> = { 1: 'lundi', 2: 'mardi', 3: 'mercredi', 4: 'jeudi', 5: 'vendredi', 6: 'samedi', 7: 'dimanche' };
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 7];

/** Jours normalisés dans l'ordre lundi→dimanche, quel que soit l'ordre de saisie/stockage. */
export function sortDaysOfWeek(days: number[]): number[] {
  const set = new Set(days);
  return WEEKDAY_ORDER.filter((d) => set.has(d));
}

/** Jour de la semaine (1=lundi..7=dimanche) d'une date calendaire 'YYYY-MM-DD', SANS fuseau
 * (la chaîne est déjà le jour local du club — même hypothèse que `dayLabel` de MatchAlertSheet). */
export function isoWeekdayOf(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dow = new Date(y, m - 1, d).getDay(); // 0=dimanche..6=samedi
  return dow === 0 ? 7 : dow;
}

/** « Lun. Mer. » (ou « Tous les jours » si les 7 sont cochés) — libellé compact du panneau. */
export function formatDaysOfWeek(days: number[]): string {
  const sorted = sortDaysOfWeek(days);
  return sorted.length === 7 ? 'Tous les jours' : sorted.map((d) => WEEKDAY_SHORT[d]).join(' ');
}

/** « chaque lundi et mercredi » — récapitulatif en clair de la feuille de création. */
export function daysRecapLabel(days: number[]): string {
  const sorted = sortDaysOfWeek(days).map((d) => WEEKDAY_FULL[d]);
  if (sorted.length === 0) return '';
  if (sorted.length === 7) return 'chaque jour';
  if (sorted.length === 1) return `chaque ${sorted[0]}`;
  return `chaque ${sorted.slice(0, -1).join(', ')} et ${sorted[sorted.length - 1]}`;
}

/** « 8h » ou « 8h30 » (heure pleine sans minutes, demie explicite) à partir d'un "HH:mm". */
export function hmLabel(hhmm: string): string {
  const [h, m] = hhmm.split(':');
  return m === '00' ? `${Number(h)}h` : `${Number(h)}h${m}`;
}

function levelSub(alert: Pick<MatchAlert, 'targetLevelMin' | 'targetLevelMax'>): string {
  return alert.targetLevelMin != null && alert.targetLevelMax != null
    ? `Niveau ${fmtLevel(alert.targetLevelMin)}–${fmtLevel(alert.targetLevelMax)}`
    : 'Tous niveaux';
}

/**
 * Libellé à deux étages d'une ligne du panneau d'alertes : `main` (jour/horaire) + `sub`
 * (niveau, et date de fin pour une récurrente). Remplace l'ancien `alertChipLabel` (une seule
 * ligne), devenu trop court pour porter les 4 attributs d'une récurrente.
 *
 * `levelEnabled = false` (club sans classement) : l'étage niveau disparaît — « Tous niveaux »
 * y annonçait un attribut inexistant sur CHAQUE alerte. ⚠️ Les morceaux de `sub` sont joints,
 * jamais concaténés : sans niveau, la date de fin d'une récurrente resterait sinon précédée
 * d'un « · » orphelin.
 */
export function alertRowLabel(alert: MatchAlert, tz: string, levelEnabled = true): { main: string; sub: string } {
  const level = levelEnabled ? [levelSub(alert)] : [];
  if (alert.recurring) {
    const main = `${formatDaysOfWeek(alert.daysOfWeek)} · ${hmLabel(alert.fromHm!)} → ${hmLabel(alert.toHm!)}`;
    const end = alert.endsAt
      ? [`jusqu'au ${new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: tz }).format(new Date(alert.endsAt))}`]
      : [];
    return { main, sub: [...level, ...end].join(' · ') };
  }
  const day = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz }).format(new Date(alert.windowStart!));
  const hm = (iso: string) => new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: tz })
    .format(new Date(iso)).replace(':00', 'h').replace(':', 'h');
  return { main: `${day} · ${hm(alert.windowStart!)} → ${hm(alert.windowEnd!)}`, sub: level.join(' · ') };
}
