// Table code d'erreur → statut HTTP du routeur `routes/lessons.ts`, déplacée telle quelle
// le 2026-10-13. Elle passe AVANT le registre global (`errors/registry.ts`) pour ce routeur.
export const LESSONS_ERROR_STATUS: Record<string, number> = {
  LESSON_NOT_FOUND:      404,
  SELF_ENROLL_DISABLED:  403,
  MEMBERSHIP_BLOCKED:    403,
  ALREADY_ENROLLED:      409,
  ENROLLMENT_NOT_FOUND:  404,
  ENROLLMENT_LOCKED:     409,
  CLUB_NOT_FOUND:        404,
};
