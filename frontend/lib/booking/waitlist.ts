import type { Reservation } from '../api';
export interface WaitlistPolicy {
  enabled: boolean; automaticEnabled: boolean; minNoticeHours: number;
  offerMinutes: number; priorityMinutes: number; lastMinuteHours: number;
}
export interface WaitlistRequest {
  id: string; matchId: string | null; sportKey: string; resourceIds: string[];
  startTime: string; endTime: string;
  status: 'WAITING' | 'OFFERED' | 'AVAILABLE' | 'CONFIRMED' | 'EXPIRED' | 'CANCELLED';
  automaticUntil: string | null; maxPriceCents: number | null; offerExpiresAt: string | null;
  offeredResourceId: string | null; offeredResourceName?: string | null;
  resourceNames?: string[]; lastError: string | null; createdAt: string; updatedAt: string;
  heldReservation?: { id: string; status: string; totalPrice: string } | null;
  match?: { title: string | null; resource: { name: string } } | null;
  user?: { firstName: string; lastName: string };
}
export interface WaitlistResource { id: string; name: string; sportKey: string; sportName: string; durations: number[] }
export interface WaitlistOverview {
  requests: WaitlistRequest[]; policy: WaitlistPolicy; serverNow: string;
  automaticAvailable: boolean; resources: WaitlistResource[];
}
export interface CreateWaitlistInput {
  matchId?: string; sportKey?: string; startTime?: string; endTime?: string; resourceIds?: string[];
  date?: string; from?: string; durationMinutes?: number;
  automaticUntil?: string; automaticNoticeHours?: number; maxPriceCents?: number; consent?: boolean;
}
export interface WaitlistCheckout {
  reservation: Reservation; expiresAt: string; offPeak: boolean;
  resource: { id: string; name: string; attributes: { format?: string };
    clubSport: { sport: { key: string; soldWhole: boolean } } };
}
export interface AdminWaitlistOverview { totalActive: number; canConfigure: boolean; requests: WaitlistRequest[]; policy: WaitlistPolicy; serverNow: string }
/** Resolve a unique wall-clock time; reject DST gaps and repeated hours. Server validates again. */
export function requestStartInstant(date: string, time: string, timezone: string): number | null {
  const wall = Date.parse(date + 'T' + time + ':00Z');
  if (!Number.isFinite(wall)) return null;
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const parts = (instant: number) => {
    const fields = Object.fromEntries(formatter.formatToParts(new Date(instant)).map(p => [p.type,p.value]));
    return fields.year + '-' + fields.month + '-' + fields.day + 'T' + fields.hour + ':' + fields.minute;
  };
  const candidates = new Set<number>();
  for (const shift of [-36,-24,-12,0,12,24,36]) {
    const sample = wall + shift * 3_600_000;
    const offset = Date.parse(parts(sample) + ':00Z') - sample;
    const candidate = wall - offset;
    if (parts(candidate) === date + 'T' + time) candidates.add(candidate);
  }
  return candidates.size === 1 ? [...candidates][0] : null;
}
export function requestIsActive(r: WaitlistRequest) { return ['WAITING', 'OFFERED', 'AVAILABLE'].includes(r.status); }
export function requestLabel(r: WaitlistRequest, now: number) {
  if (r.status === 'OFFERED' && r.offerExpiresAt && Date.parse(r.offerExpiresAt) <= now) return 'Priorité terminée';
  return { WAITING: 'En attente', OFFERED: 'À confirmer', AVAILABLE: 'Disponible sans priorité',
    CONFIRMED: 'Confirmée', EXPIRED: 'Terminée', CANCELLED: 'Retirée' }[r.status];
}
export function formatRequestDate(iso: string, timezone: string) {
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: timezone }).format(new Date(iso));
}
export function formatRequestTime(iso: string, timezone: string) {
  return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: timezone }).format(new Date(iso));
}
export function waitlistError(error: unknown) {
  const code = error instanceof Error ? error.message : '';
  return ({
    WAITLIST_DISABLED: 'Ce club a désactivé les listes d’attente.',
    WAITLIST_DUPLICATE: 'Vous avez déjà une demande pour ce créneau ou cette partie.',
    WAITLIST_LIMIT: 'Vous avez déjà 20 demandes actives dans ce club.',
    WAITLIST_INVALID: 'Vérifiez la date, l’heure et la durée : la demande doit correspondre aux créneaux du club.',
    WAITLIST_NOT_FOUND: 'Cette demande ou cette partie n’est plus accessible.',
    WAITLIST_CHANGED: 'Cette demande a changé. Actualisez pour connaître son état.',
    WAITLIST_OFFER_EXPIRED: 'Cette proposition n’est plus disponible. Aucune réservation n’a été confirmée.',
    WAITLIST_AUTOMATIC_EXPIRED: 'Il est trop tard pour une réservation automatique. Choisissez la confirmation manuelle.',
    WAITLIST_AUTOMATIC_UNAVAILABLE: 'La réservation automatique n’est pas disponible dans ce club.',
    WAITLIST_PRICE_CHANGED: 'Le prix dépasse le plafond que vous avez accepté.',
    WAITLIST_PRIORITY_RESERVED: 'Cette place est temporairement réservée au joueur prioritaire.',
    WAITLIST_SCHEDULE_CONFLICT: 'Vous avez déjà une réservation à cet horaire.',
    ONLINE_PAYMENT_REQUIRED: 'Une confirmation et un paiement de votre part sont nécessaires.',
    CARD_FINGERPRINT_REQUIRED: 'Confirmez vous-même pour enregistrer l’empreinte bancaire demandée par le club.',
    MEMBERSHIP_BLOCKED: 'Votre accès à ce club ne permet pas cette action.',
    SLOT_ALREADY_HELD: 'Ce terrain vient d’être retenu. Actualisez vos demandes.',
    SLOT_NOT_AVAILABLE: 'Ce créneau n’est plus disponible.',
    BOOKING_TOO_FAR: 'Ce créneau n’est pas encore ouvert à la réservation pour vous.',
    QUOTA_PEAK_REACHED: 'Votre quota de réservations en heures pleines est atteint.',
    QUOTA_OFFPEAK_REACHED: 'Votre quota de réservations en heures creuses est atteint.',
    RATE_LIMITED: 'Patientez quelques instants avant de réessayer.',
  } as Record<string, string>)[code] ?? 'Impossible de terminer cette action. Réessayez dans un instant.';
}
