// Table code d'erreur → statut HTTP du routeur `routes/platform.ts`, déplacée telle quelle
// le 2026-10-13. Elle passe AVANT le registre global (`errors/registry.ts`) pour ce routeur.
export const PLATFORM_ERROR_STATUS: Record<string, number> = {
  VALIDATION_ERROR: 400,
  SIRET_INVALID:    400,
  SLUG_INVALID:     400,
  SLUG_RESERVED:    400,
  TIER_INVALID:     400,
  EMAIL_TAKEN:      409,
  SLUG_TAKEN:       409,
  NO_SUBSCRIPTION:  409,
  CLUB_NOT_FOUND:   404,
  // Rattachement demandé sur une adresse sans compte utilisable : un introuvable, pas un
  // conflit — d'où 404 et non le 409 d'EMAIL_TAKEN.
  OWNER_NOT_FOUND:  404,
  SPORT_KEY_TAKEN:  409,
  SPORT_IN_USE:     409,
  SPORT_HAS_RATINGS: 409,
  SPORT_NOT_FOUND:  404,
  REPORT_NOT_FOUND: 404,
  TARGET_NOT_MEMBER: 400,
  CANNOT_IMPERSONATE_SUPERADMIN: 400,
  CAMPAIGN_SMTP_NOT_CONFIGURED: 409,
  PROSPECT_NOT_FOUND: 404,
  PROSPECT_NOT_ELIGIBLE: 409,
  FOLLOW_UP_TOO_EARLY: 409,
  FOLLOW_UP_PAUSED: 409,
  DEMO_ALREADY_PREPARED: 409,
  NO_DEMO_PREPARED: 409,
  // Réglage serveur absent, pas une faute de l'appelant : 500 assumé, et un code lisible
  // plutôt qu'une pile d'erreur — c'est `DEMO_PASSWORD` qui manque sur la machine.
  DEMO_PASSWORD_MISSING: 500,
  NOT_A_DEMO_CLUB:       400,
  DEMO_CLUB_NOT_FOUND:   404,
  FFT_IMPORT_NOT_FOUND:      404,
  FFT_IMPORT_COMPLETED:      409,
  FFT_IMPORT_TOTAL_MISMATCH: 409,
  FFT_ROWS_TOO_MANY:         413,
};
