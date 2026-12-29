// Appels de l'API — booking. Extraits de `lib/api.ts` le 2026-10-13, recopiés tels quels ;
// ils sont regroupés dans l'objet `api` par `lib/api/index.ts`.
import { request } from './client';
import type { WaitlistOverview, CreateWaitlistInput, WaitlistRequest, WaitlistCheckout, AdminWaitlistOverview, WaitlistPolicy } from '../booking/waitlist';
import { Reservation, HoldParams, OpenMatchGender } from './types';

export const bookingApi = {
  getWaitlist: (slug: string, token: string) => request<WaitlistOverview>('/api/clubs/' + slug + '/waitlist', {}, token),
  createWaitlist: (slug: string, body: CreateWaitlistInput, token: string) =>
    request<WaitlistRequest>('/api/clubs/' + slug + '/waitlist', { method: 'POST', body: JSON.stringify(body) }, token),
  withdrawWaitlist: (slug: string, id: string, token: string) =>
    request<{ ok: boolean }>('/api/clubs/' + slug + '/waitlist/' + id + '/withdraw', { method: 'POST' }, token),
  manualWaitlist: (slug: string, id: string, token: string) =>
    request<WaitlistRequest>('/api/clubs/' + slug + '/waitlist/' + id + '/manual', { method: 'POST' }, token),
  checkoutWaitlist: (slug: string, id: string, token: string) =>
    request<WaitlistCheckout>('/api/clubs/' + slug + '/waitlist/' + id + '/checkout', { method: 'POST' }, token),
  adminWaitlist: (clubId: string, token: string) =>
    request<AdminWaitlistOverview>('/api/clubs/' + clubId + '/admin/waitlist', {}, token),
  saveWaitlistPolicy: (clubId: string, body: WaitlistPolicy, token: string) =>
    request<WaitlistPolicy>('/api/clubs/' + clubId + '/admin/waitlist/policy', { method: 'PUT', body: JSON.stringify(body) }, token),

  // --- Réservation joueur ---
  holdSlot: (params: HoldParams, token: string) =>
    request<Reservation>('/api/reservations/hold', { method: 'POST', body: JSON.stringify(params) }, token),

  confirmReservation: (
    reservationId: string,
    token: string,
    options?: {
      /** `scope`: 'full' règle tout le terrain, 'share' (défaut serveur) règle la part. */
      paymentSource?: { packageId: string; scope?: 'share' | 'full' } | { subscriptionId: string };
      stripePaymentIntentId?: string;
      stripeSetupIntentId?: string;
      cgvAccepted?: boolean;
    },
  ) =>
    request<Reservation>(`/api/reservations/${reservationId}/confirm`, {
      method: 'POST',
      body: JSON.stringify(options ?? {}),
    }, token),

  applyHoldSetup: (
    reservationId: string,
    token: string,
    setup: {
      partnerUserIds?: string[];
      visibility?: 'PRIVATE' | 'PUBLIC';
      targetLevelMin?: number | null;
      targetLevelMax?: number | null;
      teams?: Record<string, 1 | 2>;
      slots?: Record<string, number>;
      competitive?: boolean;
      matchGender?: OpenMatchGender | null;
      /** Simple ou double (tennis, badminton, pickleball) — le serveur valide. */
      playFormat?: 'SINGLE' | 'DOUBLE';
    },
  ) =>
    request<Reservation>(`/api/reservations/${reservationId}/setup`, {
      method: 'POST',
      body: JSON.stringify(setup),
    }, token),

  // --- Stripe Intent (joueur) ---
  createStripeIntent: (
    slug: string,
    body: { reservationId: string; type: 'payment' | 'setup'; payShare?: boolean; cgvAccepted?: boolean },
    token: string,
  ) =>
    request<{ clientSecret: string; type: 'payment' | 'setup'; stripeAccountId: string | null; customerSessionClientSecret: string | null; platformFeeCents?: number; totalCents?: number }>(
      `/api/clubs/${slug}/stripe/intent`,
      { method: 'POST', body: JSON.stringify(body) },
      token,
    ),

  /** Crée un PaymentIntent ou SetupIntent pour une inscription payante. */
  createRegistrationIntent: (
    kind: 'tournaments' | 'events',
    eventId: string,
    regId: string,
    token: string,
  ) =>
    request<{ clientSecret: string; type: 'payment' | 'setup'; stripeAccountId: string | null; customerSessionClientSecret: string | null; platformFeeCents?: number; totalCents?: number }>(
      `/api/${kind}/${eventId}/registrations/${regId}/intent`,
      { method: 'POST', body: JSON.stringify({ cgvAccepted: true }) },
      token,
    ),

  /** Confirme côté serveur le paiement d'une inscription (après webhook Stripe). */
  confirmRegistrationPayment: (
    kind: 'tournaments' | 'events',
    eventId: string,
    regId: string,
    stripePaymentIntentId: string,
    token: string,
  ) =>
    request(
      `/api/${kind}/${eventId}/registrations/${regId}/confirm-payment`,
      { method: 'POST', body: JSON.stringify({ stripePaymentIntentId }) },
      token,
    ),
};
