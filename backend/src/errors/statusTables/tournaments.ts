// Table code d'erreur → statut HTTP du routeur `routes/tournaments.ts`, déplacée telle quelle
// le 2026-10-13. Elle passe AVANT le registre global (`errors/registry.ts`) pour ce routeur.
export const TOURNAMENTS_ERROR_STATUS: Record<string, number> = {
  TOURNAMENT_NOT_FOUND:         404,
  TOURNAMENT_NOT_OPEN:          409,
  REGISTRATION_CLOSED:          409,
  REGISTRATION_LOCKED:          409,
  PARTICIPATION_CLOSED:         409,
  REGISTRATION_NOT_FOUND:       404,
  PARTNER_NOT_FOUND:            404,
  PARTNER_IS_SELF:              400,
  USER_NOT_FOUND:               404,
  MEMBERSHIP_REQUIRED:          403,
  MEMBERSHIP_BLOCKED:           403,
  PHONE_REQUIRED:               422,
  LICENSE_REQUIRED:             422,
  SEX_REQUIRED:                 422,
  GENDER_MISMATCH:              422,
  ALREADY_REGISTERED:           409,
  ONLINE_PAYMENT_NOT_ENABLED:   409,
  STRIPE_NOT_CONFIGURED:        409,
  LEGAL_INFO_INCOMPLETE:        409,
  AMOUNT_TOO_SMALL:             400,
  NOT_PAYABLE:                  409,
  // Le PaymentIntent présenté ne désigne pas cette inscription / ce club, ou couvre un
  // montant inférieur aux frais : refus de confirmation, pas une erreur de saisie.
  PAYMENT_INTENT_MISMATCH:      409,
  UNAUTHORIZED:                 403,
  VALIDATION_ERROR:             400,
  CGV_NOT_ACCEPTED:             400,
  NOT_REGISTERED:               403,
  TOURNAMENT_NO_REFEREE:        404,
  REFEREE_NOT_CONTACTABLE:      409,
  NOT_CO_MEMBERS:               403,
  USER_BLOCKED:                 409,
  DM_DISABLED:                  409,
  CANNOT_MESSAGE_SELF:          400,
  CONVERSATION_NOT_FOUND:       404,
  RATE_LIMITED:                 429,
  // Tableaux TMC : la composition en cours n'est jamais publique (404) ; DRAW_RUNNING
  // protège register/changePartner/cancelRegistration une fois le tableau lancé.
  DRAW_NOT_AVAILABLE:           404,
  DRAW_RUNNING:                 409,
};
