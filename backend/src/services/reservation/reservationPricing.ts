/**
 * Combien doit une réservation — module PUR, aucun import.
 *
 * ⚠️ `priceSet` est le SEUL juge du repli tarif : à `true`, `totalPriceCents` fait foi, **0
 * compris** (c'est ainsi qu'un créneau offert reste offert). À `false` — toutes les lignes
 * d'avant le 2026-08-22 — on garde le comportement historique : le total s'il est positif,
 * sinon le tarif du terrain pour un COURT, sinon 0.
 *
 * ⚠️ Deux implémentations jumelles : celle-ci et `frontend/lib/caisse/caisse.ts` (`dueCents`). Un test
 * frontend LIT ce fichier pour vérifier qu'elles énoncent la même règle
 * (`frontend/__tests__/dueCentsMirror.test.ts`, modèle `scoreFormat.test.ts`).
 */
export type PricedReservationType = 'COURT' | 'COACHING' | 'TOURNAMENT' | 'EVENT';

export function dueCentsFor(input: {
  priceSet: boolean;
  totalPriceCents: number;
  type: PricedReservationType;
  /** Tarif du terrain pour ce créneau, déjà calculé par l'appelant (heures creuses comprises). */
  tariffCents: number;
}): number {
  const total = Number.isFinite(input.totalPriceCents)
    ? Math.max(0, Math.round(input.totalPriceCents))
    : 0;
  if (input.priceSet) return total;
  if (total > 0) return total;
  if (input.type !== 'COURT') return 0;
  const tariff = Math.round(input.tariffCents);
  return Number.isFinite(tariff) ? Math.max(0, tariff) : 0;
}
