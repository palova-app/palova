import { DateTime } from 'luxon';

/**
 * Fenêtres d'alerte — module PUR partagé par les alertes de parties (`matchAlert.service`)
 * et les alertes de créneau (`slotAlert.service`). Aucun import applicatif : c'est ce qui
 * permet de le tester sans base et de le réutiliser des deux côtés sans cycle.
 */

/** Valide un "HH:mm" (zéro-paddé, 24h) ; renvoie les minutes depuis minuit, ou null si invalide. */
export function hmToMinutes(hm: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(hm);
  if (!m) return null;
  const h = Number(m[1]), mm = Number(m[2]);
  if (h < 0 || h > 23 || mm < 0 || mm > 59) return null;
  return h * 60 + mm;
}

/** Forme commune aux deux familles d'alertes, pour le prédicat unifié ci-dessous. */
export interface AlertWindowShape {
  recurring: boolean;
  windowStart: Date | null;
  windowEnd: Date | null;
  daysOfWeek: number[];
  fromHm: string | null;
  toHm: string | null;
  endsAt: Date | null;
}

/**
 * Une alerte (de créneau OU de partie) retient-elle cet objet ? Règle UNIQUE : il **commence**
 * dans la fenêtre. Sa durée n'entre jamais en ligne de compte.
 *
 * ⚠️ Les deux familles ont longtemps exigé la **contenance** (l'objet devait tenir entièrement
 * dans la fenêtre). C'était un piège muet : « 18h → 19h » ne retenait aucun objet d'1 h 30, et
 * rien à l'écran ne le disait. Pire pour les parties, dont la grille s'arrête le soir : une
 * partie finissant après le dernier repère était **hors d'atteinte de toute alerte**, donc
 * jamais annoncée depuis juillet 2026. Corrigé le 2026-08-09 — ne pas revenir à la contenance.
 *
 * `endsAt` est comparé au DÉBUT de l'objet, jamais à l'instant présent : une règle qui expire
 * le 30/09 ne doit pas sonner pour un créneau du 05/10 sous prétexte qu'elle vit encore.
 *
 * Une récurrente sans `fromHm`/`toHm` (donnée corrompue) ne retient rien plutôt que de lever :
 * une alerte muette vaut mieux qu'une annulation qui échoue.
 */
export function alertCoversStart(alert: AlertWindowShape, startUtc: Date, timezone: string): boolean {
  const start = DateTime.fromJSDate(startUtc, { zone: timezone });
  if (alert.recurring) {
    if (alert.fromHm == null || alert.toHm == null) return false;
    if (alert.endsAt != null && alert.endsAt < startUtc) return false;
    if (!alert.daysOfWeek.includes(start.weekday)) return false;
    const hm = start.toFormat('HH:mm');
    return hm >= alert.fromHm && hm <= alert.toHm;
  }
  if (alert.windowStart == null || alert.windowEnd == null) return false;
  return alert.windowStart <= startUtc && startUtc <= alert.windowEnd;
}
