/**
 * « 25 € » / « 22,50 € » — jamais « 25,00 € », qui fait comptable.
 *
 * ⚠️ Extrait de `slotAlert.service` le 2026-08-10, quand l'email de confirmation de
 * réservation en a eu besoin à son tour : deux copies auraient dérivé, et deux emails du
 * même club afficheraient alors le même prix de deux façons.
 */
export function euroLabel(cents: number): string {
  const euros = cents / 100;
  return Number.isInteger(euros) ? `${euros} €` : `${euros.toFixed(2).replace('.', ',')} €`;
}
