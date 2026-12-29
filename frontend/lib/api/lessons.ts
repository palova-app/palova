// Appels de l'API — lessons. Extraits de `lib/api.ts` le 2026-10-13, recopiés tels quels ;
// ils sont regroupés dans l'objet `api` par `lib/api/index.ts`.
import { request } from './client';
import { LessonSummary, LessonDetail, LessonParticipant, LessonEnrollmentRecord, MyLessonEnrollment, CoachLessonRow } from './types';

export const lessonsApi = {
  // --- Cours (joueur) ---
  getClubLessons: (slug: string) => request<LessonSummary[]>(`/api/clubs/${slug}/lessons`),

  getLesson: (id: string) => request<LessonDetail>(`/api/lessons/${id}`),

  getLessonParticipants: (id: string) => request<LessonParticipant[]>(`/api/lessons/${id}/participants`),

  enrollLesson: (id: string, token: string) =>
    request<LessonEnrollmentRecord>(`/api/lessons/${id}/enrollment`, { method: 'POST' }, token),

  cancelLessonEnrollment: (id: string, token: string) =>
    request<{ cancelledEnrollmentId: string; promotedEnrollmentId: string | null }>(`/api/lessons/${id}/enrollment`, { method: 'DELETE' }, token),

  getMyLessons: (token: string) => request<MyLessonEnrollment[]>('/api/me/lessons', {}, token),

  // Facettes du viewer sur le club (coach, juge-arbitre) — un aller-retour pour les entrées de
  // menu. Ne 403 jamais : les facettes absentes valent false (remplace l'ancien GET /me/coach).
  getMyFacets: (slug: string, token: string) =>
    request<{ isCoach: boolean; isReferee: boolean; isOrganizer: boolean }>(`/api/clubs/${slug}/me/facets`, {}, token),

  // --- Espace coach (le coach connecté gère SES cours) ---
  getCoachLessons: (slug: string, scope: 'upcoming' | 'past', token: string) =>
    request<CoachLessonRow[]>(`/api/clubs/${slug}/me/coach/lessons?scope=${scope}`, {}, token),
  coachEnrollStudent: (slug: string, lessonId: string, userId: string, token: string) =>
    request<{ id: string; status: string }>(`/api/clubs/${slug}/me/coach/lessons/${lessonId}/students`, { method: 'POST', body: JSON.stringify({ userId }) }, token),
  coachRemoveStudent: (slug: string, lessonId: string, enrollId: string, token: string) =>
    request<{ cancelledEnrollmentId: string; promotedEnrollmentId: string | null }>(`/api/clubs/${slug}/me/coach/lessons/${lessonId}/students/${enrollId}`, { method: 'DELETE' }, token),
};
