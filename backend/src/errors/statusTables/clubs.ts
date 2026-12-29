// Table code d'erreur → statut HTTP du routeur `routes/clubs.ts`, déplacée telle quelle
// le 2026-10-13. Elle passe AVANT le registre global (`errors/registry.ts`) pour ce routeur.
export const CLUBS_ERROR_STATUS: Record<string, number> = {
  WAITLIST_PRIORITY_RESERVED: 409,
  WAITLIST_OFFER_EXPIRED: 409,
  WAITLIST_SCHEDULE_CONFLICT: 409,
  VALIDATION_ERROR:      400,
  CGV_NOT_ACCEPTED:      400,
  SIRET_INVALID:         400,
  SIRET_NOT_FOUND:       400,
  SIRET_INACTIVE:        400,
  SLUG_RESERVED:         400,
  SLUG_TAKEN:            409,
  CLUB_NOT_FOUND:        404,
  SPORT_NOT_FOUND:       404,
  PAGE_NOT_FOUND:        404,
  MEMBERSHIP_REQUIRED:   403,
  MEMBERSHIP_BLOCKED:    403,
  LEVEL_SYSTEM_DISABLED: 403,
  RESERVATION_NOT_FOUND: 404,
  CLUB_MISMATCH:         403,
  MATCH_NOT_JOINABLE:    409,
  MATCH_CHAT_CLOSED:     409, // fil archivé (partie annulée/redevenue privée) : lecture seule
  MATCH_FULL:            409,
  MATCH_IN_PAST:         409,
  ALREADY_JOINED:        409,
  ORGANIZER_CANNOT_LEAVE: 403,
  NOT_ORGANIZER:          403,
  TEAM_SIDE_FULL:         400,
  TEAM_INVALID:           400,
  TEAM_SLOT_TAKEN:        400,
  CANNOT_REMOVE_ORGANIZER: 409,
  PARTICIPANT_NOT_FOUND: 404,
  SUBSCRIPTION_NOT_FOUND: 404,
  ALREADY_PARTICIPANT:   409,
  CHAT_FORBIDDEN:        403,
  NOT_ALLOWED:           403,
  MESSAGE_NOT_FOUND:     404,
  NOT_A_MEMBER:          404,
  FRIEND_REQUESTS_DISABLED: 409,
  CANNOT_FRIEND_SELF:       400,
  REQUEST_NOT_FOUND:        404,
  OFFER_NOT_FOUND:          404,
  AMOUNT_TOO_SMALL:         400,
  // Abonnement reconduit : le client sait quoi faire de ces deux-là — poser une carte, ou la
  // reposer. Un 500 muet lui laisserait un bouton qui « ne marche pas ».
  PAYMENT_METHOD_REQUIRED:  409,
  CARD_SETUP_INCOMPLETE:    409,
  ALREADY_SUBSCRIBED:       409,
  PLAN_NOT_SELLABLE:        404,
  // Pré-inscription (preRegistration.service).
  PRE_REGISTRATION_EXISTS:      409,
  PRE_REGISTRATION_NOT_PENDING: 409,
  PRE_REGISTRATION_NOT_FOUND:   404,
  MEMBER_NOT_FOUND:         404,
  STRIPE_NOT_CONFIGURED:    409,
  LEGAL_INFO_INCOMPLETE:    409,
  NOT_PAYABLE:              409,
  // Le PaymentIntent présenté ne désigne pas ce participant / ce club, ou couvre un montant
  // inférieur à sa part : refus de confirmation, pas une erreur de saisie (miroir tournaments.ts).
  PAYMENT_INTENT_MISMATCH:  409,
  UNAUTHORIZED:             403,
  RATE_LIMITED:             429,
  ALERT_LIMIT_REACHED:      409,
  ALERT_WINDOW_INVALID:     400,
  ALERT_LEVEL_INVALID:      400,
  RECURRING_ALERT_LIMIT_REACHED: 409,
  ALERT_DAYS_INVALID:            400,
  ALERT_END_DATE_INVALID:        400,
  // Alertes de CRÉNEAU : quotas propres, donc codes propres — un joueur peut être à 3/3
  // d'un côté et à 0/3 de l'autre, le client doit pouvoir le dire sans se tromper.
  SLOT_ALERT_LIMIT_REACHED:           409,
  RECURRING_SLOT_ALERT_LIMIT_REACHED: 409,
  NOT_A_COACH:           403,
  LESSON_NOT_YOURS:      403,
  LESSON_NOT_FOUND:      404,
  ENROLLMENT_LOCKED:     409,
  ENROLLMENT_NOT_FOUND:  404,
  ALREADY_ENROLLED:      409,
  NOT_A_REFEREE:         403,
  // Ni juge-arbitre, ni organisateur d'events : distinct de NOT_A_REFEREE, qui garde les
  // surfaces réservées aux tournois (table de marque, roster). Le réglage de disponibilité,
  // lui, sert les deux facettes.
  NOT_A_HOST:            403,
  TOURNAMENT_NOT_YOURS:  403,
  TOURNAMENT_NOT_FOUND:  404,
  // Import du fichier d'inscriptions par le J/A. ⚠️ Sans cette ligne, un fichier trop gros
  // rendait « Erreur interne du serveur » là où le service nomme exactement ce qui bloque —
  // le défaut qui a valu un 500 en prod sur les parties genrées le 2026-08-18. La porte STAFF
  // (`admin.ts`) l'avait déjà, par héritage de l'import du fichier adhérents.
  IMPORT_TOO_LARGE:      413,
  INVALID_DATE:          400,
  // Table de marque du J/A (cœur partagé services/tournament/tournament.service.ts) —
  // NOT_A_MEMBER existe déjà ci-dessus à 404 (partagé avec follow/friendship), non dupliqué ici.
  ALREADY_ON_BENCH:      409,
  BENCH_ENTRY_NOT_FOUND: 404,
  TOURNAMENT_NOT_OPEN:   409,
  SEX_REQUIRED:          400,
  GENDER_MISMATCH:       400,
  USER_NOT_FOUND:        404,
  ALREADY_REGISTERED:    409,
  REGISTRATION_NOT_FOUND: 404,
  PARTNER_IS_SELF:       400, // apparier/inscrire un joueur avec lui-même (createPairedRegistration)
  // Délégation à la messagerie (mark-table/contact) : gardes DM souveraines même sous
  // bypassOptOut, cf. le miroir dans tournaments.ts (POST /:id/contact-referee).
  NOT_CO_MEMBERS:         403,
  USER_BLOCKED:           409,
  DM_DISABLED:            409,
  CANNOT_MESSAGE_SELF:    400,
  CONVERSATION_NOT_FOUND: 404,
  // Moteur de tableaux TMC (cœur partagé services/tournamentDraw/tournamentDraw.service.ts) —
  // TOURNAMENT_NOT_FOUND/VALIDATION_ERROR déjà présents ci-dessus, non dupliqués.
  NOT_PADEL_TOURNAMENT:  409,
  DRAW_SIZE_INVALID:     409,
  DRAW_NOT_COMPOSING:    409,
  DRAW_RUNNING:          409,
  DRAW_NOT_RUNNING:      409,
  DRAW_STALE:            409,
  MATCH_NOT_FOUND:       404,
  MATCH_NOT_READY:       409,
  MATCH_IS_BYE:          409,
  DOWNSTREAM_SCORED:     409,
  TOURNAMENT_CANCELLED:  409,
  SCORE_FORMAT_INVALID:  400,
  PALETTE_INVALID:       400,
  VISIBILITY_INVALID:    400,
  // Convocations (services/tournamentDraw/convocation.service.ts).
  CONVOCATION_CLOSED:          409,
  CONVOCATION_NOTHING_TO_SEND: 409,
  CONVOCATION_PAST:            409,
  MATCH_ALREADY_STARTED: 409,
  MATCH_ALREADY_SCORED:  409,
  // Groupe de chat post-clôture (tournoi/event, groupChat.service.ts).
  GROUP_CHAT_NOT_FOUND:  404,
  GROUP_CHAT_CLOSED:     409,
  GROUP_CHAT_ANNOUNCE_ONLY: 409,
  EVENT_NOT_FOUND:       404,
  // Distinct du NOT_A_MEMBER partagé follow/friendship ci-dessus (404) : le groupe de chat
  // veut un 403 pour l'appartenance, cf. spec §6 (ne pas mélanger les erreurs des 2 features).
  GROUP_CHAT_NOT_A_MEMBER: 403,
  // Arrêt d'abonnement par l'abonné lui-même : sans cette ligne, un refus légitime
  // sortirait en 500 opaque et l'écran ne pourrait rien expliquer au joueur.
  // (SUBSCRIPTION_NOT_FOUND est déjà mappé plus haut.)
  COMMITMENT_NOT_ENDED:   409,
  // Création de club en libre-service fermée (phase pilote) : 403 et non 404 — la route
  // existe, elle est simplement close, et l'écran doit pouvoir le dire au lieu d'un 500 muet.
  CLUB_SIGNUP_CLOSED:     403,
};
