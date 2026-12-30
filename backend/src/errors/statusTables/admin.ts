// Table code d'erreur → statut HTTP du routeur `routes/admin.ts`, déplacée telle quelle
// le 2026-10-13. Elle passe AVANT le registre global (`errors/registry.ts`) pour ce routeur.
export const ADMIN_ERROR_STATUS: Record<string, number> = {
  // Factures des frais de réservation en ligne (platformFeeInvoice.service).
  MONTH_NOT_CLOSED:   409,
  NOTHING_TO_INVOICE: 404,
  TASK_NOT_FOUND:        404,
  TASK_CHANGED:          409,
  TASK_ASSIGNEE_INVALID: 400,
  FORBIDDEN:             403,
  // Pré-inscription (preRegistration.service).
  PRE_REGISTRATION_NOT_FOUND:   404,
  PRE_REGISTRATION_NOT_PENDING: 409,
  // Levé par assertLevelSystem. Il vivait dans 5 `if` inline dupliqués au fond des routes :
  // la 6ᵉ route qui aurait oublié le sien serait tombée en 500 au lieu de 403. Ce code est
  // déjà mappé de la même façon dans clubs.ts, matches.ts et reservations.ts.
  LEVEL_SYSTEM_DISABLED: 403,
  MATCH_NOT_DISPUTED:    409, // même mapping que routes/matches.ts
  RESOURCE_NOT_FOUND:    404,
  RESOURCE_HAS_RESERVATIONS: 409,
  CLUB_SPORT_NOT_FOUND:  404,
  SPORT_NOT_FOUND:       404,
  // Un sport ne se retire que vide : sans cette ligne, le club lirait « Erreur interne du
  // serveur » là où le service a nommé exactement ce qui le retient.
  SPORT_IN_USE:          409,
  VALIDATION_ERROR:      400,
  BROADCAST_EMAIL_DISABLED: 409,
  // Journée de caisse. ⚠️ Sans ces trois lignes, le comptoir lirait « Erreur interne du
  // serveur » là où le service a nommé exactement ce qui bloque — c'est le défaut qui a valu
  // un 500 en prod sur les parties genrées le 2026-08-18.
  CASH_SESSION_CHANGED:    409,
  CASH_SESSION_CLOSED:     409,
  CASH_SESSION_NOT_OPEN:   409,
  CASH_SESSION_NOT_CLOSED: 409,
  IMPORT_TOO_LARGE:      413, // import du fichier adhérents : au-delà du plafond, on refuse net
  CLUB_MISMATCH:         403,
  RESERVATION_NOT_FOUND: 404,
  ALREADY_CANCELLED:     409,
  // Déplacer une tenue de place (PENDING) échangerait le créneau sous les pieds du joueur
  // qui est en train de payer — cf. adminRescheduleReservation.
  RESERVATION_NOT_CONFIRMED: 409,
  USER_NOT_FOUND:        404,
  MEMBER_NOT_FOUND:      404,
  PSEUDO_INVALID:        400,
  PSEUDO_TAKEN:           409,
  REFEREE_INVALID:       400,  // J/A désigné qui n'est pas un membre ACTIVE portant la facette (create/update tournoi)
  ORGANIZER_INVALID:     400,  // idem pour l'organisateur d'un event (create/update event + création de série)
  CANNOT_CHANGE_OWNER:   403,
  CANNOT_CHANGE_SELF:    409,
  MEMBER_IS_STAFF:       409,
  NOTE_NOT_FOUND:        404,
  ANNOUNCEMENT_NOT_FOUND: 404,
  SPONSOR_NOT_FOUND:      404,
  TOURNAMENT_NOT_FOUND:   404,
  EVENT_NOT_FOUND:        404,
  HAS_REGISTRATIONS:           409,
  REGISTRATION_NOT_FOUND:      404,
  ONLINE_PAYMENT_NOT_ENABLED:  409,
  SLOT_NOT_AVAILABLE:    409,
  // Plus d'un terrain coché ET un titulaire ou des joueurs : le geste n'a pas de sens (quatre
  // joueurs sur six terrains), et c'est un refus franc plutôt qu'un arbitrage en silence.
  MULTI_COURT_NO_PLAYERS: 400,
  // Ouvrir les places sans titulaire : pas d'organisateur, donc aucune clé de répartition du
  // prix. Même famille de refus franc que celui du dessus.
  OPEN_MATCH_NEEDS_HOLDER: 400,
  // Bloquer des terrains exige de savoir combien de JOURS couvrir : sans heure de fin sur
  // l'épreuve, la question n'a pas de réponse. L'écran le dit et propose de la renseigner.
  END_TIME_REQUIRED:     409,
  // « Libérer ces créneaux » ne porte que sur ce que l'écran a NOMMÉ : une réservation qui ne
  // chevauche aucun créneau de l'épreuve n'a rien à faire dans le lot.
  RESERVATION_NOT_IN_WINDOW: 409,
  TEMPLATE_NOT_FOUND:     404,
  PACKAGE_NOT_FOUND:      404,
  PACKAGE_EXPIRED:        409,
  PAYMENT_NOT_FOUND:      404,
  INSUFFICIENT_BALANCE:   409,
  PAYMENT_EXCEEDS_DUE:    409,
  // Le terrain est déjà soldé alors que la PART du joueur, elle, reste positive — distinct pour
  // que le comptoir n'affiche pas « le montant dépasse la part du joueur » à tort.
  PAYMENT_EXCEEDS_RESERVATION_DUE: 409,
  PARTICIPANT_NOT_FOUND:  404,
  CLUB_NOT_FOUND:         404,
  TOO_MANY_PLAYERS:        409,
  RESERVATION_HAS_NO_MEMBER: 409,
  CANNOT_REMOVE_ORGANIZER: 409,
  PARTNER_DUPLICATE:       409,
  REFUND_EXCEEDS_PAID:    409,
  ALREADY_REFUNDED:       409,
  STRIPE_NOT_CONFIGURED:  422,
  CARD_DECLINED:          402,
  NO_CARD_ON_FILE:        422,
  // Créneau à venir, tenue de place, ou annulation faite dans les temps par le joueur :
  // il n'y a aucune absence à facturer (cf. `noShowChargeable`).
  NO_SHOW_NOT_CHARGEABLE: 409,
  STRIPE_ERROR:           500,
  PAGE_NOT_FOUND:         404,
  FAQ_ITEM_NOT_FOUND:     404,
  SERIES_NOT_FOUND:       404,
  SERIES_TOO_LONG:        400,
  LESSON_NOT_FOUND:       404,
  COACH_NOT_FOUND:        404,
  ENROLLMENT_NOT_FOUND:   404,
  ALREADY_ENROLLED:       409,
  MEMBERSHIP_BLOCKED:     403,
  PLAN_NOT_FOUND:         404,
  // Le plan existe mais n'est plus commercialisable (inactif, hors fenêtre de vente, saison
  // terminée, reste sous le plancher, ou reconduit interdit au comptoir) : 409, pas 404.
  PLAN_NOT_SELLABLE:      409,
  SUBSCRIPTION_NOT_FOUND: 404,
  SUBSCRIPTION_NOT_RENEWABLE: 409,
  // Arrêt demandé avant la fin d'engagement par quelqu'un qui ne peut pas forcer (STAFF) :
  // 409, pas 500 — l'écran doit pouvoir proposer la date la plus proche possible.
  COMMITMENT_NOT_ENDED:   409,
  EMAIL_TYPE_UNKNOWN:     404,
  // Surcharge d'email qui supprime une mention légalement obligatoire : refus de saisie,
  // pas une panne — 400 pour que l'ecran puisse le dire au club.
  MISSING_REQUIRED_VARS:  400,
  REPORT_NOT_FOUND:       404,
  PHOTO_LIMIT_REACHED:    409,
  PHOTO_NOT_FOUND:        404,
  ALREADY_SUBSCRIBED:     409,
  NOTHING_TO_SUBSCRIBE:   409,
  NO_BILLING_ACCOUNT:     409,
  SERIES_CANCELLED:       409,
  RATE_LIMITED:           429,
  SUPPORT_UNAVAILABLE:    502,
  ATTACHMENT_TOO_LARGE:    400,
  TOO_MANY_ATTACHMENTS:    400,
  ATTACHMENT_TYPE_REJECTED: 400,
  // Table de marque du J/A côté staff (cœur partagé services/tournament/tournament.service.ts, miroir
  // exact des routes J/A de clubs.ts — Task 8). REGISTRATION_NOT_FOUND, USER_NOT_FOUND,
  // TOURNAMENT_NOT_FOUND et VALIDATION_ERROR sont déjà mappés ci-dessus, non dupliqués.
  // NOT_A_MEMBER (assertActiveMember) est un message DISTINCT de MEMBER_NOT_FOUND (déjà
  // présent ci-dessus pour assertClubMember/removeMember) — pas de doublon, code différent.
  NOT_A_MEMBER:          404,
  FFT_SEX_REQUIRED:         409,
  FFT_CANDIDATE_NOT_FOUND:  404,
  FFT_CANDIDATE_AMBIGUOUS:  409,
  FFT_LINK_OWNED_BY_PLAYER: 409,
  ALREADY_ON_BENCH:      409,
  BENCH_ENTRY_NOT_FOUND: 404,
  TOURNAMENT_NOT_OPEN:   409,
  SEX_REQUIRED:          400,
  GENDER_MISMATCH:       400,
  // Comptoir : ajouter ou remplacer un joueur sur une partie GENRÉE passe désormais par la
  // même garde que /parties (`admitToGenderedMatch`). Sans ces deux codes ici, le caissier
  // lirait « Erreur interne du serveur » là où le geste est simplement refusé.
  GENDER_NOT_FEMALE:     409,
  GENDER_TEAM_FULL:      409,
  ALREADY_REGISTERED:    409,
  PARTNER_IS_SELF:       400,
  // Délégation à la messagerie (mark-table/contact) : gardes DM souveraines même sous
  // bypassOptOut, cf. le miroir dans tournaments.ts (POST /:id/contact-referee).
  NOT_CO_MEMBERS:         403,
  USER_BLOCKED:           409,
  DM_DISABLED:            409,
  CANNOT_MESSAGE_SELF:    400,
  CONVERSATION_NOT_FOUND: 404,
  PROMOTION_NOT_FOUND:    404,
  // Moteur de tableaux TMC (cœur partagé services/tournamentDraw/tournamentDraw.service.ts, miroir
  // exact des routes J/A de clubs.ts). MATCH_NOT_FOUND n'existe qu'ici côté tableaux.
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
  // Code de porte (services/access). ⚠️ Jamais 401 ici : le client se déconnecterait.
  ACCESS_DISABLED:             404,
  ACCESS_CREDENTIALS_REQUIRED: 400,
  ACCESS_AREA_REQUIRED:        400,
  ACCESS_STATIC_CODE_INVALID:  400,
  ACCESS_NOT_FOUND:            404,
  ACCESS_PROVIDER_AUTH:        409,
  ACCESS_PROVIDER_REFUSED:     409,
  ACCESS_CODE_NOT_READY:       409,
  ACCESS_SECRET_UNREADABLE:    409,
  ACCESS_PROVIDER_UNREACHABLE: 502,
  ACCESS_KEY_INVALID:          503,
};
