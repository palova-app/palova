/**
 * Aide joueur : le mode d'emploi de Palova vu du joueur, servi sur /aide.
 * Le contenu vit au BACKEND parce que chaque réponse dépend des réglages du club
 * (conditions d'applicabilité + interpolation). Le club peut masquer ou réécrire
 * chaque réponse (ClubFaqItem.socleId) — cf. clubPage.service.
 */

export const HELP_CATEGORIES = [
  'Réserver un terrain',
  'Annuler ou modifier',
  'Payer, carnets & abonnements',
  'Jouer à plusieurs',
  'Tournois & events',
  'Cours & coachs',
  'Mon niveau & mes résultats',
  'Communauté',
  'Mon compte & mes données',
  'Venir au club',
] as const;

export type PlayerHelpCategory = (typeof HELP_CATEGORIES)[number];

export type QuotaLimits = { peak: number | null; offPeak: number | null };
export type QuotaConfig = { model: 'UPCOMING' | 'WEEKLY'; subscriber: QuotaLimits; nonSubscriber: QuotaLimits };
export type OffPeakConfig = Record<number, { start: number; end: number }[]>;
export type SportInfo = { key: string; name: string; durations: number[] };

/** Tout ce dont les réponses ont besoin. Construit UNE fois par lecture. */
export interface PlayerHelpContext {
  name: string;
  slug: string;
  timezone: string;
  publicBookingDays: number;
  memberBookingDays: number;
  bookingReleaseMode: 'DAY_AT_HOUR' | 'ROLLING_SLOT' | 'WINDOW_SHIFT';
  publicReleaseHour: number;
  memberReleaseHour: number;
  cancellationCutoffHours: number;
  playerChangeCutoffHours: number;
  refundOnCancelWithinCutoff: boolean;
  requireOnlinePayment: boolean;
  /** Stripe ACTIVE : le club PEUT encaisser en ligne. */
  onlinePaymentActive: boolean;
  levelSystemEnabled: boolean;
  quotas: QuotaConfig | null;
  offPeak: OffPeakConfig | null;
  sports: SportInfo[];
  sellsPackages: boolean;
  sellsSubscriptions: boolean;
  hasLessons: boolean;
  hasEvents: boolean;
  legalEmail: string | null;
  legalPhone: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  openingHoursText: string | null;
  /** ids des entrées `clubAnswered` auxquelles le club a répondu (cf. surcharge). */
  clubAnswered: Set<string>;
}

export interface PlayerHelpEntry {
  /** ⚠️ CLÉ DE DONNÉES (surcharge du club) : ne jamais renommer un id publié. */
  id: string;
  category: PlayerHelpCategory;
  question: (ctx: PlayerHelpContext) => string;
  answer: (ctx: PlayerHelpContext) => string;
  /** Applicabilité. Absente = toujours affichée. */
  when?: (ctx: PlayerHelpContext) => boolean;
  /** Question suggérée sans réponse Palova : sort seulement si le club a répondu. */
  clubAnswered?: true;
}

/** Une entrée résolue pour un club donné (ce que voit la lecture publique). */
export interface ResolvedHelpEntry {
  id: string;
  category: PlayerHelpCategory;
  question: string;
  answer: string;
}
