// Appels de l'API — events. Extraits de `lib/api.ts` le 2026-10-13, recopiés tels quels ;
// ils sont regroupés dans l'objet `api` par `lib/api/index.ts`.
import { request } from './client';
import { RegistrationPaymentInfo, ClubEvent, ClubEventDetail, EventRegistrationRecord, EventParticipant, AdminEventRegistration, AdminEventDetail, CreateEventBody, UpdateEventBody, ExclusionPeriod, CreateEventSeriesBody, CreateEventSeriesResult } from './types';

export const eventsApi = {
  // --- Events (public + joueur) ---
  getClubEvents: (slug: string) => request<ClubEvent[]>(`/api/clubs/${slug}/events`),

  getEvent: (id: string) => request<ClubEventDetail>(`/api/events/${id}`),

  getEventParticipants: (id: string) => request<EventParticipant[]>(`/api/events/${id}/participants`),

  registerEvent: (id: string, token: string) =>
    request<{ registration: EventRegistrationRecord; payment: RegistrationPaymentInfo }>(`/api/events/${id}/register`, { method: 'POST' }, token),

  cancelEventRegistration: (id: string, token: string) =>
    request<EventRegistrationRecord>(`/api/events/${id}/registration`, { method: 'DELETE' }, token),

  // --- Events (back-office club) ---
  adminGetEvents: (clubId: string, token: string) =>
    request<ClubEvent[]>(`/api/clubs/${clubId}/admin/events`, {}, token),

  adminGetEvent: (clubId: string, id: string, token: string) =>
    request<AdminEventDetail>(`/api/clubs/${clubId}/admin/events/${id}`, {}, token),

  adminCreateEvent: (clubId: string, body: CreateEventBody, token: string) =>
    request<ClubEvent>(`/api/clubs/${clubId}/admin/events`, { method: 'POST', body: JSON.stringify(body) }, token),

  adminUpdateEvent: (clubId: string, id: string, body: UpdateEventBody, token: string) =>
    request<ClubEvent>(`/api/clubs/${clubId}/admin/events/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, token),

  adminDeleteEvent: (clubId: string, id: string, token: string) =>
    request<{ ok: boolean }>(`/api/clubs/${clubId}/admin/events/${id}`, { method: 'DELETE' }, token),

  adminPromoteEventRegistration: (clubId: string, eventId: string, regId: string, token: string) =>
    request<AdminEventRegistration>(`/api/clubs/${clubId}/admin/events/${eventId}/registrations/${regId}`, { method: 'PATCH' }, token),

  adminRemoveEventRegistration: (clubId: string, eventId: string, regId: string, token: string) =>
    request<{ id: string }>(`/api/clubs/${clubId}/admin/events/${eventId}/registrations/${regId}`, { method: 'DELETE' }, token),

  adminCreateEventSeries: (clubId: string, body: CreateEventSeriesBody, token: string) =>
    request<CreateEventSeriesResult>(`/api/clubs/${clubId}/admin/event-series`, { method: 'POST', body: JSON.stringify(body) }, token),

  adminExtendEventSeries: (clubId: string, seriesId: string, endDate: string, token: string) =>
    request<{ created: number; excluded: number }>(`/api/clubs/${clubId}/admin/event-series/${seriesId}/extend`, { method: 'POST', body: JSON.stringify({ endDate }) }, token),

  adminCancelEventSeries: (clubId: string, seriesId: string, token: string) =>
    request<{ cancelled: number }>(`/api/clubs/${clubId}/admin/event-series/${seriesId}`, { method: 'DELETE' }, token),

  adminGetEventSeries: (clubId: string, seriesId: string, token: string) =>
    request<{ excludedDates: ExclusionPeriod[] }>(`/api/clubs/${clubId}/admin/event-series/${seriesId}`, {}, token),

  adminExcludeEventSeriesPeriod: (clubId: string, seriesId: string, period: ExclusionPeriod, token: string) =>
    request<{ cancelled: number }>(`/api/clubs/${clubId}/admin/event-series/${seriesId}/exclude`, { method: 'POST', body: JSON.stringify(period) }, token),
};
