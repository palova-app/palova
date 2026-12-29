/**
 * D'où vient un euro encaissé — module PUR (aucun import, aucun I/O, aucune horloge).
 *
 * La compta savait ventiler par MOYEN de paiement (« 300 € en carte »), jamais par NATURE
 * (« 300 € de terrain »). Les deux réponses vivent déjà dans `Payment` : ce module ne fait
 * que lire les clés étrangères qui y sont posées, dans un ordre figé.
 *
 * ⚠️ POINT DE PASSAGE UNIQUE. Toute surface qui veut nommer la nature d'un paiement passe
 * par ici — le miroir client `frontend/lib/caisse/saleNature.ts` porte les libellés et est gardé
 * aligné par un test qui LIT ce fichier (modèle `scoreFormat.test.ts`). Deux classifications
 * du même paiement, c'est la famille de piège des « DEUX grilles jumelles ».
 *
 * ⚠️ L'ORDRE est la seule règle réellement porteuse. Dans la base d'aujourd'hui les
 * discriminants sont mutuellement exclusifs (une inscription tournoi ne porte pas de
 * réservation, une vente de carnet non plus) — SAUF `noShow`, qui porte toujours la
 * réservation qu'il facture. Classé sur le type, un débit d'absence se compterait en recette
 * de terrain : le club lirait avoir vendu un créneau que personne n'a joué.
 *
 * ⚠️ `sourcePackageId` / `sourceSubscriptionId` (les CONSOMMATIONS) ne sont volontairement
 * PAS des discriminants : consommer un carnet sur un court reste une recette de terrain,
 * simplement encaissée un autre jour. C'est `MONEY_METHODS` (accounting.service) qui décide
 * si la ligne est de l'argent, pas ce module.
 */

/** Type de réservation, recopié de l'enum Prisma pour que le module reste sans import. */
export type SaleReservationType = 'COURT' | 'COACHING' | 'TOURNAMENT' | 'EVENT';

export const SALE_NATURES = [
  'COURT',
  'COACHING',
  'TOURNAMENT',
  'EVENT',
  'PACKAGE_SALE',
  'SUBSCRIPTION_SALE',
  'NO_SHOW',
  'OTHER',
] as const;

export type SaleNature = (typeof SALE_NATURES)[number];

export interface SaleNatureInput {
  noShow: boolean;
  memberPackageId: string | null;
  subscriptionId: string | null;
  tournamentRegistrationId: string | null;
  eventRegistrationId: string | null;
  reservationType: SaleReservationType | null;
}

/** Le premier discriminant qui répond gagne. Ne pas réordonner sans relire le test. */
export function saleNature(p: SaleNatureInput): SaleNature {
  if (p.noShow) return 'NO_SHOW';
  if (p.memberPackageId) return 'PACKAGE_SALE';
  if (p.subscriptionId) return 'SUBSCRIPTION_SALE';
  if (p.tournamentRegistrationId) return 'TOURNAMENT';
  if (p.eventRegistrationId) return 'EVENT';
  if (p.reservationType) return p.reservationType;
  return 'OTHER';
}
