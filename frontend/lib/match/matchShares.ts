/**
 * Miroir de `backend/src/services/match/matchShares.ts#shareDivisor` : un sport loué en entier
 * (simulateur de golf) n'a qu'une place payante, celle de l'organisateur.
 *
 * ⚠️ Toute règle de répartition reste côté serveur ; ce miroir ne sert qu'à l'AFFICHAGE avant
 * réservation (la modale doit annoncer le montant que le serveur réclamera).
 */
export function shareDivisor(soldWhole: boolean, capacity: number): number {
  return soldWhole ? 1 : capacity;
}
