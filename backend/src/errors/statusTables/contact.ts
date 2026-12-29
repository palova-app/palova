// Table code d'erreur → statut HTTP du routeur `routes/contact.ts`, déplacée telle quelle
// le 2026-10-13. Elle passe AVANT le registre global (`errors/registry.ts`) pour ce routeur.
export const CONTACT_ERROR_STATUS: Record<string, number> = {
  VALIDATION_ERROR:        400,
  SUPPORT_UNAVAILABLE:     503,
  ATTACHMENT_TOO_LARGE:    400,
  TOO_MANY_ATTACHMENTS:    400,
  ATTACHMENT_TYPE_REJECTED: 400,
};
