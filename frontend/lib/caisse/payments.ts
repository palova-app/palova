import type { MyPaymentMethod, PaymentMethod } from '@/lib/api';

/** Centimes → « 25,00 € ». */
export function eurosFromCents(cents: number): string {
  return `${(cents / 100).toFixed(2).replace('.', ',')} €`;
}

/** Chaîne (ou nombre) décimale euros (ex. Decimal Prisma sérialisé, "25.00") → « 25,00 € ». */
export function eurosFromString(value: string | number): string {
  return `${Number(value).toFixed(2).replace('.', ',')} €`;
}

const THOUSANDS_SEPARATORS = /[   ]/g;

/** Centimes → « 29 € » / « 1 010 € » (séparateur de milliers, sans décimales inutiles).
 *  toLocaleString('fr-FR') sépare les milliers par une espace insécable/fine (U+00A0/U+202F,
 *  selon la version d'ICU) — normalisée ici en espace normale pour un rendu prévisible. */
export function eurosCompact(cents: number): string {
  const value = cents / 100;
  const s = (Number.isInteger(value)
    ? value.toLocaleString('fr-FR')
    : value.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  ).replace(THOUSANDS_SEPARATORS, ' ');
  return `${s} €`;
}

/** Nombre ou chaîne d'euros → « 25 » / « 25,50 » (sans le signe € — le caller l'ajoute en JSX). */
export function eurosTrim(value: string | number): string {
  const n = typeof value === 'string' ? Number(value) : value;
  return n % 1 === 0 ? String(n) : n.toFixed(2).replace('.', ',');
}

const METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Espèces',
  CARD: 'Carte',
  TRANSFER: 'Virement',
  ONLINE: 'Carte en ligne',
  OTHER: 'Autre',
  VOUCHER: 'Ticket CE',
  CHEQUE: 'Chèque',
  CLUB: 'Au club',
  PACK_CREDIT: 'Carnet',
  WALLET: 'Porte-monnaie',
  MEMBER: 'Abonnement',
  SUBSCRIPTION: 'Abonnement',
};

export function paymentMethodLabel(method: PaymentMethod): string {
  return METHOD_LABELS[method] ?? method;
}

// Minimum Stripe (0,50 €) — même plancher que BookingModal (`shareTooSmall`) et le backend
// (AMOUNT_TOO_SMALL) : en dessous, « Payer maintenant » n'a pas de sens à proposer.
export const MIN_STRIPE_EUROS = 0.5;

/**
 * Le club accepte-t-il la CB en ligne ? `onlinePaymentEnabled` (additif : stripeAccountStatus
 * ACTIVE ET socle légal complet) prime quand il est présent dans le payload ; repli sur le
 * statut Stripe brut sinon. Même formule reprise par ClubHouse (club-house), ClubReserve
 * (BookingModal) et OpenMatchModals (confirmation de « rejoindre ») — une seule source.
 */
export function clubStripeActive(club: { onlinePaymentEnabled?: boolean; stripeAccountStatus: string }): boolean {
  return club.onlinePaymentEnabled ?? (club.stripeAccountStatus === 'ACTIVE');
}

/**
 * Ce qu'on propose pour régler sa part en rejoignant une partie ouverte : `payable` dit si
 * « Payer maintenant » a un sens (le club accepte la CB ET la part dépasse le plancher Stripe),
 * `clubOffered` dit s'il faut EN PLUS un bouton « Régler au club ». Quand le paiement en ligne
 * n'est pas proposable du tout (`payable` faux), il n'y a rien à ajouter : le bouton principal
 * devient alors « Rejoindre » et VAUT DÉJÀ un règlement au club (cf. RailJoinModals/
 * OpenMatchModals) — un second bouton ferait doublon, donc `clubOffered` reste `false` dans ce
 * cas plutôt que `true`. Partagé par RailJoinModals (rails, club par carte) et OpenMatchModals
 * (page club, club unique) pour que ces deux familles de confirmation ne divergent jamais.
 */
export function joinPaymentOptions(params: {
  stripeActive?: boolean;
  requireOnlinePayment?: boolean;
  pricePerPlayer?: string;
}): { payable: boolean; clubOffered: boolean } {
  const part = Number(params.pricePerPlayer ?? '0');
  const payable = !!params.stripeActive && part >= MIN_STRIPE_EUROS;
  const clubOffered = payable && !params.requireOnlinePayment;
  return { payable, clubOffered };
}

/**
 * « Visa •••• 4242 · exp 04/2027 », repli « Carte enregistrée » si détails manquants.
 * ⚠️ Paramètre STRUCTUREL comme `cardExpired` : seuls brand/last4/expMonth/expYear entrent en
 * jeu, pas `blocking` — un typage large ferait porter le champ à chaque appelant pour rien.
 */
export function cardLabel(pm: { brand: string | null; last4: string | null; expMonth: number | null; expYear: number | null }): string {
  if (!pm.last4) return 'Carte enregistrée';
  const brand = pm.brand ? pm.brand.charAt(0).toUpperCase() + pm.brand.slice(1) : 'Carte';
  const exp = pm.expMonth && pm.expYear ? ` · exp ${String(pm.expMonth).padStart(2, '0')}/${pm.expYear}` : '';
  return `${brand} •••• ${pm.last4}${exp}`;
}

/**
 * Carte périmée ? ⚠️ Convention Stripe : elle reste valide jusqu'à la FIN de son mois
 * d'expiration — une carte « exp 08/2026 » fonctionne tout le mois d'août 2026.
 * Détails absents (carte enregistrée avant leur stockage) → `false` : on n'affirme rien
 * qu'on ne sait pas, une fausse pastille ferait retirer une carte qui marche.
 * ⚠️ Le paramètre est STRUCTUREL, pas `MyPaymentMethod` : ce helper n'a besoin que des deux
 * champs d'expiration, pas de `blocking` (ajouté au type complet en même temps que les
 * routes d'ajout/remplacement) — le typer largement obligerait chaque appelant à fabriquer
 * un objet entier pour rien.
 */
export function cardExpired(
  pm: { expMonth: number | null; expYear: number | null },
  now: Date = new Date(),
): boolean {
  if (!pm.expMonth || !pm.expYear) return false;
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  return pm.expYear < y || (pm.expYear === y && pm.expMonth < m);
}
