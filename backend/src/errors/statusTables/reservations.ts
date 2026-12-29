// Table code d'erreur → statut HTTP du routeur `routes/reservations.ts`, déplacée telle quelle
// le 2026-10-13. Elle passe AVANT le registre global (`errors/registry.ts`) pour ce routeur.
export const RESERVATIONS_ERROR_STATUS: Record<string, number> = {
  WAITLIST_PRIORITY_RESERVED: 409,
  WAITLIST_OFFER_EXPIRED: 409,
  WAITLIST_SCHEDULE_CONFLICT: 409,
  SLOT_ALREADY_HELD:        409,
  // Redis muet : la tenue de place ne peut pas être posée. 503 (et non 500) — c'est une
  // indisponibilité passagère du service, pas une demande invalide ni un bug. Cf. holdLock.ts.
  BOOKING_LOCK_UNAVAILABLE: 503,
  SLOT_NOT_AVAILABLE:       409,
  RESERVATION_NOT_FOUND:    404,
  RESERVATION_NOT_PENDING:  409,
  SLOT_NO_LONGER_AVAILABLE: 409,
  UNAUTHORIZED:             403,
  ALREADY_CANCELLED:        409,
  BOOKING_TOO_FAR:          409,
  MEMBERSHIP_BLOCKED:       403,
  RESERVATION_NOT_ACTIVE:   409,
  RESERVATION_IN_PAST:      409,
  OUT_OF_HOURS:             409,
  RESOURCE_NOT_FOUND:       404,
  CLUB_MISMATCH:            403,
  VALIDATION_ERROR:         400,
  OPEN_MATCH_PADEL_ONLY:    400,
  INSUFFICIENT_BALANCE:     409,
  PACKAGE_NOT_FOUND:        404,
  ONLINE_PAYMENT_REQUIRED:   402,
  CARD_FINGERPRINT_REQUIRED: 402,
  PAYMENT_NOT_SUCCEEDED:     402,
  SETUP_NOT_SUCCEEDED:       402,
  // Le PaymentIntent présenté ne désigne pas cette réservation / ce club.
  PAYMENT_INTENT_MISMATCH:   402,
  // Un intent Stripe a été présenté à un club sans compte connecté : invérifiable.
  STRIPE_NOT_CONFIGURED:     409,
  CGV_NOT_ACCEPTED:          402, // pré-condition au paiement, comme les gardes Stripe frères
  QUOTA_PEAK_REACHED:       409,
  QUOTA_OFFPEAK_REACHED:    409,
  TOO_MANY_PLAYERS:         409,
  PARTNER_NOT_MEMBER:       403,
  PARTNER_DUPLICATE:        400,
  PLAYER_CHANGE_TOO_LATE:   409,
  CANCELLATION_TOO_LATE:    409,
  MEMBER_NOT_FOUND:         404,
  PARTICIPANT_NOT_FOUND:    404,
  CANNOT_REMOVE_ORGANIZER:  409,
  RESERVATION_HAS_NO_MEMBER: 409,
  LEVEL_SYSTEM_DISABLED:     403,
  TEAM_INVALID:             400,
  TEAM_SIDE_FULL:           400,
  TEAM_SLOT_TAKEN:          400,
  // « Je change de côté » (POST /:id/my-slot) : les places G/D n'existent qu'en padel double.
  NOT_A_PARTICIPANT:        403,
  SLOT_NOT_APPLICABLE:      400,
  MATCH_IN_PAST:            409,
  RATE_LIMITED:             429,
  // ⚠️ Parties genrées (Féminine / Mixte) et bascule Classée/Amicale : ces codes étaient
  // levés par le service mais ABSENTS d'ici — `handleError` passait la main au filet général
  // et le joueur lisait « Erreur interne du serveur » (constaté en prod le 2026-08-18) alors
  // que le front tient déjà les libellés français prêts (VISIBILITY_ERR, MatchSegments.tsx).
  // ⚠️ Toute erreur ajoutée à applyHoldSetup / setReservationVisibility / applyAddParticipant
  // doit atterrir ICI : c'est la seule porte de ce routeur.
  MATCH_ALREADY_RECORDED:       409,
  SEX_REQUIRED:                 400,
  GENDER_NOT_FEMALE:            409,
  GENDER_ORGANIZER_NOT_FEMALE:  409,
  GENDER_TEAM_FULL:             409,
  GENDER_PARTICIPANTS_CONFLICT: 409,
};
