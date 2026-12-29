/**
 * Le tiroir-caisse — module PUR (aucun import, aucun I/O, aucune horloge).
 *
 * Ce que le comptoir fait à 22 h : compter les billets, les comparer à ce que la caisse dit,
 * constater l'écart, signer la journée.
 */

/**
 * ⚠️ SEULES LES ESPÈCES SE COMPTENT. Carte, virement et paiement en ligne se rapprochent par
 * le relevé de la BANQUE, pas par le tiroir : les faire compter au caissier lui demanderait de
 * vérifier de l'argent qu'il n'a jamais eu en main. Ils s'affichent en lecture, ils n'entrent
 * jamais dans l'attendu.
 *
 * ⚠️ Le prépayé n'y est pas non plus, pour une raison encore plus simple : un carnet consommé
 * n'a mis aucun billet dans le tiroir. C'est la même séparation que « Encaissé net ».
 */
export const DRAWER_METHODS = ['CASH'] as const;

export function isDrawerMethod(method: string): boolean {
  return (DRAWER_METHODS as readonly string[]).includes(method);
}

/**
 * Ce que le tiroir DEVRAIT contenir : le fond de caisse du matin, plus les espèces encaissées,
 * moins les espèces rendues.
 *
 * ⚠️ Ce montant est FIGÉ à la clôture (`CashSession.expectedCash`), jamais recalculé à la
 * lecture. Un remboursement saisi le lendemain sur un paiement de la veille changerait sinon
 * l'attendu d'une journée déjà signée — et donc l'écart constaté avec elle, qui porte la
 * signature de quelqu'un.
 */
export function expectedCashCents(openingFloatCents: number, inCents: number, outCents: number): number {
  return Math.round(openingFloatCents) + Math.round(inCents) - Math.round(outCents);
}

/**
 * L'écart : compté moins attendu. Positif = il y a plus dans le tiroir que prévu.
 *
 * ⚠️ Un écart n'est ni une erreur ni un blocage : on le constate, on le commente, on clôt.
 * Un comptoir a des écarts ; refuser la clôture ferait inventer un chiffre au caissier, ce qui
 * est exactement ce qu'un contrôle de caisse cherche à empêcher.
 */
export function varianceCents(countedCents: number, expectedCents: number): number {
  return Math.round(countedCents) - Math.round(expectedCents);
}

/** Une journée au format `YYYY-MM-DD` — la seule forme acceptée pour `businessDate`. */
export function isBusinessDate(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
}
