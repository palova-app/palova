/**
 * Frais de réservation en ligne Palova — SEULE source de vérité (pur, aucun I/O).
 *
 * 0,10 € par place, payé par le joueur EN PLUS du prix du club, sur les paiements en ligne à
 * l'unité (terrain, place de partie ouverte, inscription tournoi / event, débits off-session de
 * liste d'attente). Jamais sur les offres, abonnements récurrents, comptoir ni no-show.
 * Prélevé par Stripe via `application_fee_amount` sur la direct charge du compte connecté.
 *
 * ⚠️ Interrupteur : `PLATFORM_FEE_ENABLED=1` pour l'allumer. Éteint par défaut, et tant qu'il
 * l'est, tout se comporte exactement comme avant (aucun frais, aucun affichage). Ne l'allumer en
 * prod qu'après la validation comptable / juridique d'Emil (spec 2026-11-28).
 *
 * ⚠️ Miroir client : `frontend/lib/booking/platformFee.ts`, gardé aligné par un test qui LIT
 * ce fichier. Toucher l'un = toucher l'autre dans le même commit.
 *
 * ⚠️ Sans effet sur une installation tierce : le relevé et les factures sont émis à NOTRE nom
 * (`platformFeeInvoice.service.ts`), et les textes légaux de ces frais sont les nôtres.
 */
import { isSelfHosted } from '../../utils/operator';

export const PLATFORM_FEE_PER_PLACE_CENTS = 10;

export function isPlatformFeeEnabled(): boolean {
  return process.env.PLATFORM_FEE_ENABLED === '1' && !isSelfHosted();
}

/** Frais pour `places` places, interrupteur compris (0 s'il est éteint). */
export function platformFeeCents(places: number): number {
  if (!isPlatformFeeEnabled()) return 0;
  if (!Number.isInteger(places) || places <= 0) return 0;
  return places * PLATFORM_FEE_PER_PLACE_CENTS;
}

/** Frais par place exposé au front (0 si éteint). */
export function onlineFeePerPlaceCents(): number {
  return isPlatformFeeEnabled() ? PLATFORM_FEE_PER_PLACE_CENTS : 0;
}

/**
 * Part du CLUB dans un PaymentIntent : ce qui a été débité moins le frais Palova posé en
 * metadata à la création. Un PI sans `platformFeeCents` (créé avant le frais, ou interrupteur
 * éteint) est entièrement au club. C'est ce montant — jamais le montant Stripe brut — qui
 * s'écrit dans `Payment.amount` et qui se compare au prix d'une place.
 */
export function feeOfIntent(pi: { metadata?: Record<string, string> | null }): number {
  const n = Number(pi.metadata?.platformFeeCents ?? 0);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

export function clubAmountOfIntent(pi: {
  amount?: number | null; amount_received?: number | null; metadata?: Record<string, string> | null;
}): number {
  const charged = pi.amount_received ?? pi.amount ?? 0;
  return Math.max(0, charged - feeOfIntent(pi));
}
