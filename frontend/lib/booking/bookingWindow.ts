import type { BookingReleaseMode } from '../api';

const DAY_MS = 86_400_000;

/** Heure (0-23) de `now` dans le fuseau `tz`. */
function hourInTz(now: Date, tz: string): number {
  const h = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: tz }).format(now);
  return Number(h) % 24; // '24' (minuit) → 0
}

/** Clé calendaire 'YYYY-MM-DD' de `instant` dans le fuseau `tz`. */
export function dayKeyInTz(instant: Date, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: tz }).format(instant);
}

/** Minutes depuis minuit (0-1439) de `instant` dans le fuseau `tz`. */
function minutesInTz(instant: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz }).formatToParts(instant);
  const h = Number(parts.find((p) => p.type === 'hour')?.value) % 24;
  const m = Number(parts.find((p) => p.type === 'minute')?.value);
  return h * 60 + m;
}

/** Ajoute `n` jours à une clé 'YYYY-MM-DD' (arithmétique calendaire pure, sans fuseau). */
export function addDaysToKey(key: string, n: number): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export interface BookingWindow {
  /** Dernier jour sélectionnable 'YYYY-MM-DD' (pour DateSelector.maxKey). */
  maxDayKey: string;
  /** Un créneau (startTime ISO) est-il déjà ouvert à la réservation ? */
  slotAllowed: (startIso: string) => boolean;
}

/**
 * Fenêtre de réservation effective côté affichage — miroir de
 * backend `maxBookableInstant`. `now` = instant courant ; `tz` = fuseau du club.
 */
export function bookingWindow(
  now: Date, tz: string, windowDays: number, mode: BookingReleaseMode, releaseHour: number,
): BookingWindow {
  const W = Math.max(0, Math.trunc(windowDays || 0));
  const H = Math.min(23, Math.max(0, Math.trunc(releaseHour || 0)));
  const todayKey = dayKeyInTz(now, tz);

  if (mode === 'ROLLING_SLOT') {
    const maxInstant = now.getTime() + W * DAY_MS;
    return {
      maxDayKey: addDaysToKey(todayKey, W),
      slotAllowed: (iso) => new Date(iso).getTime() <= maxInstant,
    };
  }
  if (mode === 'WINDOW_SHIFT') {
    const maxDayKey = addDaysToKey(todayKey, W);
    return {
      maxDayKey,
      slotAllowed: (iso) => {
        const k = dayKeyInTz(new Date(iso), tz);
        if (k < maxDayKey) return true;
        if (k > maxDayKey) return false;
        return minutesInTz(new Date(iso), tz) <= H * 60;
      },
    };
  }
  // DAY_AT_HOUR (défaut) : journée entière ouverte → gating au niveau du jour.
  const released = hourInTz(now, tz) >= H ? W : Math.max(0, W - 1);
  return {
    maxDayKey: addDaysToKey(todayKey, released),
    slotAllowed: () => true,
  };
}

export interface NextOpening {
  opensAtMs: number; // instant de la prochaine bascule de fenêtre
  dayKey: string;    // jour 'YYYY-MM-DD' qui devient réservable à cet instant
}

/** Prochain instant local à HH:00 (tz du club), corrigé des bascules DST. */
function nextLocalInstantAtHour(now: Date, tz: string, H: number): number {
  const target = H * 60;
  let deltaMin = target - minutesInTz(now, tz);
  if (deltaMin <= 0) deltaMin += 1440;
  // Ancre sur le début de la minute en cours : sinon les secondes/ms de `now` (page chargée
  // en cours de minute) se répercutent telles quelles sur la cible (HH:00:23 au lieu de HH:00:00).
  // Les décalages horaires réels sont toujours des multiples entiers de la minute UTC, donc
  // arrondir sur `now.getTime()` aligne aussi le début de la minute locale.
  const flooredNow = now.getTime() - (now.getTime() % 60_000);
  let t = flooredNow + deltaMin * 60_000;
  // Correction DST : si l'heure locale atteinte n'est pas H:00 pile, ajuste de
  // l'écart constaté (normalisé sur [-12h, +12h] pour gérer le tour de minuit).
  let miss = target - minutesInTz(new Date(t), tz);
  if (miss > 720) miss -= 1440;
  if (miss < -720) miss += 1440;
  return t + miss * 60_000;
}

/**
 * Rendez-vous d'ouverture de la fenêtre de réservation — miroir de `bookingWindow`
 * ci-dessus : le prochain instant où un NOUVEAU jour devient réservable, et lequel.
 * ROLLING_SLOT (glissement continu, pas de bascule) et fenêtre nulle → null.
 * La fenêtre est celle DU JOUEUR : l'appelant passe les valeurs membre ou public.
 */
export function nextOpening(
  now: Date, tz: string, windowDays: number, mode: BookingReleaseMode, releaseHour: number,
): NextOpening | null {
  const W = Math.max(0, Math.trunc(windowDays || 0));
  const H = Math.min(23, Math.max(0, Math.trunc(releaseHour || 0)));
  if (mode === 'ROLLING_SLOT' || W === 0) return null;
  // DAY_AT_HOUR : bascule à la prochaine occurrence de H heure locale.
  // WINDOW_SHIFT : le max avance au changement de jour → bascule au prochain minuit local.
  const opensAtMs = nextLocalInstantAtHour(now, tz, mode === 'WINDOW_SHIFT' ? 0 : H);
  return { opensAtMs, dayKey: addDaysToKey(dayKeyInTz(new Date(opensAtMs), tz), W) };
}

/** Un segment de compte à rebours : « 3 » + « h », « 05 » + « min »… */
export interface CountdownPart { value: string; unit: string }

/**
 * Compte à rebours DÉCOUPÉ en segments étiquetés. Un `hh:mm:ss` / `mm:ss` (la forme d’avant)
 * ne dit pas ce qu’il compte : « 37:58 » se lit aussi bien 37 min que 37 h, et « 23:00:00 »
 * ressemble à une heure de la journée. Le panneau d'attente n'affiche que ce compteur,
 * donc l'ambiguïté y est totale : on porte l'unité à côté du nombre.
 * Les heures ne sont jamais paddées (« 3 h », pas « 03 h ») ; minutes et secondes le sont
 * dès qu'un segment les précède, pour que la largeur ne bouge pas d'une seconde à l'autre.
 */
export function countdownParts(ms: number): CountdownPart[] {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return [
    { value: String(h), unit: 'h' },
    { value: String(m).padStart(2, '0'), unit: 'min' },
    { value: String(s).padStart(2, '0'), unit: 's' },
  ];
  if (m > 0) return [
    { value: String(m), unit: 'min' },
    { value: String(s).padStart(2, '0'), unit: 's' },
  ];
  return [{ value: String(s), unit: 's' }];
}

/** Les mêmes segments en une ligne : « 3 h 12 min 45 s » — pour le bandeau discret. */
export function countdownLabel(ms: number): string {
  return countdownParts(ms).map((p) => `${p.value} ${p.unit}`).join(' ');
}

/** « 10h00 », « minuit » — l'heure d'un rendez-vous d'ouverture, en clair. */
function releaseHourLabel(h: number): string {
  return h === 0 ? 'minuit' : `${h}h00`;
}

/**
 * La règle de mise en vente du club, en une phrase — l'information qui manquait au joueur :
 * un cadenas sans explication passe pour une panne. `null` en ROLLING_SLOT (fenêtre
 * glissante : aucun rendez-vous, donc aucun panneau d'attente) et à fenêtre nulle.
 * ⚠️ `windowDays`/`releaseHour` sont ceux DU LECTEUR (membre ou public) — l'appelant a déjà
 * fait ce choix pour `bookingWindow`/`nextOpening`, cette phrase doit dire la même chose.
 */
export function releaseRuleLabel(
  mode: BookingReleaseMode, windowDays: number, releaseHour: number,
): string | null {
  const W = Math.max(0, Math.trunc(windowDays || 0));
  const H = Math.min(23, Math.max(0, Math.trunc(releaseHour || 0)));
  if (mode === 'ROLLING_SLOT' || W === 0) return null;
  const days = `${W} jour${W > 1 ? 's' : ''} à l’avance`;
  if (mode === 'WINDOW_SHIFT') return `Ce club ouvre ses créneaux ${days} : chaque nuit, une journée de plus devient réservable.`;
  return `Ce club ouvre ses créneaux ${days}, chaque jour à ${releaseHourLabel(H)}.`;
}
