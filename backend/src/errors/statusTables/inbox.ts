// Table code d'erreur → statut HTTP du routeur `routes/inbox.ts`, déplacée telle quelle
// le 2026-10-13. Elle passe AVANT le registre global (`errors/registry.ts`) pour ce routeur.
export const INBOX_ERROR_STATUS: Record<string, number> = {
  VALIDATION_ERROR:         400,
  CLUB_NOT_FOUND:           404,
  CONVERSATION_NOT_FOUND:   404,
  GROUP_CHAT_NOT_FOUND:     404,
  RESERVATION_NOT_FOUND:    404,
  GROUP_CHAT_NOT_A_MEMBER:  403,
  MEMBERSHIP_BLOCKED:       403,
  MATCH_NOT_JOINABLE:       403,
};
