// Table code d'erreur → statut HTTP du routeur `routes/conversations.ts`, déplacée telle quelle
// le 2026-10-13. Elle passe AVANT le registre global (`errors/registry.ts`) pour ce routeur.
export const CONVERSATIONS_ERROR_STATUS: Record<string, number> = {
  CONVERSATION_NOT_FOUND: 404,
  MESSAGE_NOT_FOUND:      404,
  NOT_CO_MEMBERS:         403,
  NOT_ALLOWED:            403,
  USER_BLOCKED:           409,
  DM_DISABLED:            409,
  CANNOT_MESSAGE_SELF:    400,
  CANNOT_BLOCK_SELF:      400,
  VALIDATION_ERROR:       400,
  RATE_LIMITED:           429,
};
