/**
 * Miroir client du frais de réservation en ligne (`backend/src/services/caisse/platformFee.ts`).
 * Le serveur dit si le frais est actif via `onlineFeePerPlaceCents` (0 = éteint ou club sans
 * paiement en ligne) ; le front ADDITIONNE ce frais au prix fourni par le serveur, il ne divise
 * jamais un prix. Gardé aligné par `__tests__/lib/booking/platformFee.test.ts` (lit le backend).
 */

export const PLATFORM_FEE_PER_PLACE_CENTS = 10;

export function feeCents(feePerPlaceCents: number | null | undefined, places: number): number {
  const per = Number(feePerPlaceCents ?? 0);
  if (!Number.isInteger(per) || per <= 0 || !Number.isInteger(places) || places <= 0) return 0;
  return per * places;
}

export function formatCentsEur(cents: number): string {
  return `${(cents / 100).toFixed(2).replace('.', ',')} €`;
}

/** « dont 0,40 € de frais de réservation en ligne (non remboursés si vous annulez) », ou null. */
export function feeNotice(feePerPlaceCents: number | null | undefined, places: number): string | null {
  const f = feeCents(feePerPlaceCents, places);
  if (f === 0) return null;
  return `dont ${formatCentsEur(f)} de frais de réservation en ligne (non remboursés si vous annulez)`;
}
