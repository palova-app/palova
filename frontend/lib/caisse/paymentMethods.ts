import type { PaymentMethod } from '@/lib/api';

/**
 * Moyens qui font entrer de l'ARGENT dans la caisse du club.
 *
 * ⚠️ Recopie de `MONEY_METHODS` (`backend/src/services/caisse/accounting.service.ts`), qui décide de
 * ce qu'est « Encaissé net ». Une recopie, pas un import : le front n'importe pas de backend.
 * C'est `__tests__/lib/caisse/paymentMethods.test.ts` qui tient les deux alignées — il LIT le fichier
 * backend et fait échouer la suite dès qu'un moyen diverge (même dispositif que `scoreFormat`
 * et `openingHours`).
 */
export const MONEY_METHODS: PaymentMethod[] = ['CASH', 'CARD', 'TRANSFER', 'ONLINE', 'OTHER', 'VOUCHER', 'CHEQUE', 'CLUB'];

/**
 * Moyens PRÉPAYÉS : le joueur consomme un droit déjà acheté (carnet, abonnement, portefeuille).
 * Aucune entrée d'argent ce jour-là — les additionner à l'encaissement gonflerait la recette.
 */
export const PREPAID_METHODS: PaymentMethod[] = ['PACK_CREDIT', 'WALLET', 'MEMBER', 'SUBSCRIPTION'];

export function isMoneyMethod(method: string): boolean {
  return (MONEY_METHODS as string[]).includes(method);
}
