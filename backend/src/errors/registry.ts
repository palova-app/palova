import { WAITLIST_ERROR_STATUS } from './statusTables/waitlist';
// Registre UNIQUE « code d'erreur métier → statut HTTP ».
//
// Les services lèvent une `Error` dont le message est un CODE. Avant ce registre, chaque
// routeur avait sa propre table : un code levé par un service mais absent de la table du
// routeur qui l'atteignait
// tombait dans le gestionnaire terminal et l'utilisateur lisait « Erreur interne du serveur »
// (cf. le bug des parties genrées, docs/fonctionnalites/reserver.md).
//
// Désormais :
//   1. la table du routeur reste prioritaire (`statusTables/<routeur>.ts`, comportement inchangé) ;
//   2. à défaut, ce registre répond — pour TOUS les routeurs, y compris ceux sans table ;
//   3. un test (`__tests__/registry.test.ts`) vérifie que chaque code levé dans `src/` a un
//      statut ici, ou figure dans `INTERNAL_ERROR_CODES`.
import { ADMIN_ERROR_STATUS } from './statusTables/admin';
import { CLUBS_ERROR_STATUS } from './statusTables/clubs';
import { CONTACT_ERROR_STATUS } from './statusTables/contact';
import { CONVERSATIONS_ERROR_STATUS } from './statusTables/conversations';
import { EVENTS_ERROR_STATUS } from './statusTables/events';
import { FFT_RANKING_ERROR_STATUS } from './statusTables/fftRanking';
import { INBOX_ERROR_STATUS } from './statusTables/inbox';
import { LESSONS_ERROR_STATUS } from './statusTables/lessons';
import { PLAYER_RANK_ERROR_STATUS } from './statusTables/playerRank';
import { PLATFORM_ERROR_STATUS } from './statusTables/platform';
import { RESERVATIONS_ERROR_STATUS } from './statusTables/reservations';
import { TOURNAMENTS_ERROR_STATUS } from './statusTables/tournaments';

/**
 * Codes que deux routeurs traduisent différemment. Chaque routeur garde SON statut (sa table
 * passe en premier) ; cette valeur ne sert qu'aux routeurs qui ne connaissent pas le code.
 * Choix : le statut majoritaire entre les tables.
 */
const CONFLICT_DEFAULTS: Record<string, number> = {
  CGV_NOT_ACCEPTED: 400,        // reservations : 402
  GENDER_MISMATCH: 400,         // tournaments : 422
  MATCH_NOT_JOINABLE: 409,      // inbox : 403
  PARTNER_DUPLICATE: 400,       // admin : 409
  PAYMENT_INTENT_MISMATCH: 409, // reservations : 402
  PLAN_NOT_SELLABLE: 409,       // clubs : 404
  SEX_REQUIRED: 400,            // tournaments : 422
  STRIPE_NOT_CONFIGURED: 409,   // admin : 422
  SUPPORT_UNAVAILABLE: 503,     // admin : 502
};

/**
 * Codes levés par des services et traduits par des routeurs SANS table (correspondances écrites
 * à la main dans `matches.ts`, `players.ts`, `me.ts`, `invite.ts`), ou qui n'étaient traduits
 * nulle part. Les statuts recopient ceux de ces routeurs ; ces derniers restent inchangés.
 */
const OTHER_ROUTES: Record<string, number> = {
  CANNOT_FOLLOW_SELF: 400,
  INVALID_EMAIL: 400,
  INVALID_PASSWORD: 401,
  MATCH_ALREADY_EXISTS: 409,
  MATCH_ALREADY_SETTLED: 409,
  MATCH_NOT_PENDING: 409,
  MATCH_NOT_PLAYED_YET: 400,
  MEMBERSHIP_NOT_FOUND: 404,
  NEEDS_FOUR_PLAYERS: 400,
  NOT_A_COURT_RESERVATION: 400,
  NOT_A_MATCH_PLAYER: 403,
  OWNS_CLUB: 409,
  PLAYER_NOT_FOUND: 404,
  STRIPE_HAS_PENDING_ONLINE_PAYMENTS: 409,
  // Levés par `confirmReservation` quand le joueur a choisi « Mon abonnement » : n'étaient dans
  // AUCUNE table, donc le joueur lisait « Erreur interne du serveur ».
  SUBSCRIPTION_CAP_REACHED: 409,
  SUBSCRIPTION_NOT_APPLICABLE: 409,
};

/**
 * Codes qui ne doivent JAMAIS atteindre un client : erreurs internes rattrapées par leur
 * appelant ou volontairement remontées en 500 (et donc vers GlitchTip).
 */
export const INTERNAL_ERROR_CODES: ReadonlySet<string> = new Set([
  'DUE_PARTICIPANT_LEFT_BEFORE_CONFIRMATION', // simple rapport à GlitchTip, jamais levé
  'FFT_PDF_HEADER_NOT_FOUND',                 // import FFT : rattrapé par le job / l'import
  'FFT_PDF_UNREADABLE',
  'INVALID_CRON_LOCK_TTL',                    // mauvaise configuration du planificateur
  'LOGO_PATH_INVALID',                        // icônes : repli Palova silencieux
  'LOGO_TOO_LARGE',
  'LOGO_TOO_MANY_REDIRECTS',
  'LOGO_URL_INVALID',
  'RATING_NOT_FINITE',                        // dernier rempart du niveau : un 500 est voulu
]);

// Ordre de fusion : la dernière table gagne, puis les défauts de conflit tranchent.
export const ERROR_STATUS: Readonly<Record<string, number>> = Object.freeze({
  ...OTHER_ROUTES,
  ...WAITLIST_ERROR_STATUS,
  ...FFT_RANKING_ERROR_STATUS,
  ...PLAYER_RANK_ERROR_STATUS,
  ...CONTACT_ERROR_STATUS,
  ...CONVERSATIONS_ERROR_STATUS,
  ...INBOX_ERROR_STATUS,
  ...LESSONS_ERROR_STATUS,
  ...PLATFORM_ERROR_STATUS,
  ...EVENTS_ERROR_STATUS,
  ...TOURNAMENTS_ERROR_STATUS,
  ...RESERVATIONS_ERROR_STATUS,
  ...CLUBS_ERROR_STATUS,
  ...ADMIN_ERROR_STATUS,
  ...CONFLICT_DEFAULTS,
});

/** Statut d'un code : la table locale d'abord, puis le registre. `undefined` = erreur inattendue. */
export function statusFor(code: string, local?: Record<string, number>): number | undefined {
  return local?.[code] ?? ERROR_STATUS[code];
}
