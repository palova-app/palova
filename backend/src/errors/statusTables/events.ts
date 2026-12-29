// Table code d'erreur → statut HTTP du routeur `routes/events.ts`, déplacée telle quelle
// le 2026-10-13. Elle passe AVANT le registre global (`errors/registry.ts`) pour ce routeur.
export const EVENTS_ERROR_STATUS: Record<string, number> = {
  EVENT_NOT_FOUND:              404,
  EVENT_NOT_OPEN:               409,
  REGISTRATION_CLOSED:          409,
  REGISTRATION_LOCKED:          409,
  REGISTRATION_NOT_FOUND:       404,
  MEMBERSHIP_REQUIRED:          403,
  MEMBERSHIP_BLOCKED:           403,
  ALREADY_REGISTERED:           409,
  ONLINE_PAYMENT_NOT_ENABLED:   409,
  STRIPE_NOT_CONFIGURED:        409,
  LEGAL_INFO_INCOMPLETE:        409,
  AMOUNT_TOO_SMALL:             400,
  NOT_PAYABLE:                  409,
  // Le PaymentIntent présenté ne désigne pas cette inscription / ce club, ou couvre un
  // montant inférieur au prix : refus de confirmation, pas une erreur de saisie.
  PAYMENT_INTENT_MISMATCH:      409,
  UNAUTHORIZED:                 403,
  VALIDATION_ERROR:             400,
  CGV_NOT_ACCEPTED:             400,
  NOT_REGISTERED:               403,
  EVENT_NO_ORGANIZER:           404,
  ORGANIZER_NOT_CONTACTABLE:    409,
  NOT_CO_MEMBERS:               403,
  USER_BLOCKED:                 409,
  DM_DISABLED:                  409,
  CANNOT_MESSAGE_SELF:          400,
  CONVERSATION_NOT_FOUND:       404,
  // Levé par assertRateLimit('dm:newconv') dans messaging.getOrCreateConversation, que
  // /contact-organizer appelle. Sans cette ligne : 500 au joueur + fausse alerte observabilité.
  RATE_LIMITED:                 429,
};
