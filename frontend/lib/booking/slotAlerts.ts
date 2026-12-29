import type { SlotAlert } from '@/lib/api';
import { formatDaysOfWeek, hmLabel } from '@/lib/match/matchAlerts';

/**
 * Alertes de créneau — helpers d'affichage. Tout ce qui touche aux jours de la semaine, aux
 * repères horaires et à la fenêtre pré-remplie est RÉUTILISÉ depuis `lib/match/matchAlerts.ts`
 * (`ALERT_MARKS`, `snapAlertWindow`, `alertWindowForSlot`, `todayInTz`, `nowHmInTz`,
 * `isoWeekdayOf`, `daysRecapLabel`, `WEEKDAY_SHORT`) : les deux familles d'alertes ont la
 * même forme ET la même règle de fenêtre, seul l'OBJET guetté diffère (un terrain qui se
 * libère / une partie qui cherche des joueurs). Ne pas recopier ces fonctions ici.
 */

export const MAX_ONE_OFF_SLOT_ALERTS = 3;
export const MAX_RECURRING_SLOT_ALERTS = 2;


/**
 * Libellé à deux étages d'une ligne du panneau : `main` (jour/horaire) + `sub` (date de fin
 * d'une récurrente, sinon vide). Pas d'étage « niveau » — une alerte de créneau n'en a pas.
 */
export function slotAlertRowLabel(alert: SlotAlert, tz: string): { main: string; sub: string } {
  if (alert.recurring) {
    const main = `${formatDaysOfWeek(alert.daysOfWeek)} · ${hmLabel(alert.fromHm!)} → ${hmLabel(alert.toHm!)}`;
    const sub = alert.endsAt
      ? `jusqu'au ${new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: tz }).format(new Date(alert.endsAt))}`
      : '';
    return { main, sub };
  }
  const day = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz })
    .format(new Date(alert.windowStart!));
  const hm = (iso: string) => new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: tz })
    .format(new Date(iso)).replace(':00', 'h').replace(':', 'h');
  return { main: `${day} · ${hm(alert.windowStart!)} → ${hm(alert.windowEnd!)}`, sub: '' };
}

// État ouvert/fermé du panneau d'alertes de la grille Réserver. Clé DÉDIÉE, distincte de
// `palova:parties-alerts-open` : les deux panneaux se replient indépendamment. Replié par
// DÉFAUT, comme celui de /parties.
const ALERTS_OPEN_KEY = 'palova:reserve-alerts-open';

export function loadReserveAlertsOpenPref(): boolean {
  if (typeof window === 'undefined') return false;
  try { return window.localStorage.getItem(ALERTS_OPEN_KEY) === '1'; }
  catch { return false; }
}

export function saveReserveAlertsOpenPref(open: boolean): void {
  if (typeof window === 'undefined') return;
  try { window.localStorage.setItem(ALERTS_OPEN_KEY, open ? '1' : '0'); }
  catch { /* quota / mode privé : on ignore */ }
}
