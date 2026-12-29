/**
 * « Cette réservation peut-elle être facturée en absence ? » — module PUR, aucun I/O.
 *
 * ⚠️ SOURCE UNIQUE de la règle, partagée par ses DEUX consommateurs : le drapeau
 * `canChargeNoShow` servi par `listClubReservations` (ce que le club VOIT) et la garde de
 * `POST /reservations/:id/no-show-charge` (ce que le serveur ACCEPTE). Même famille de piège
 * que les « DEUX grilles jumelles » des horaires : les laisser diverger, c'est soit un bouton
 * qui échoue au clic, soit — bien pire — un débit acceptable par requête forgée sur une
 * réservation que personne n'a manquée.
 */

export interface NoShowCandidate {
  status: string;
  startTime: Date;
  /** Posé par `performCancel`. `null` sur les annulations antérieures au champ. */
  cancelledAt?: Date | null;
}

/**
 * Règle :
 * 1. **Le créneau doit avoir commencé.** On ne facture pas une absence à venir — sans ça, un
 *    tap malheureux débitait la carte d'un joueur pour un terrain qu'il n'a pas encore joué.
 * 2. `CONFIRMED` → oui. C'est le cas nominal : le joueur ne pouvait PLUS annuler
 *    (`CANCELLATION_TOO_LATE` côté joueur) et n'est pas venu.
 * 3. `CANCELLED` → oui **seulement si l'annulation est postérieure à la limite d'annulation**
 *    du club. En deçà de cette limite, l'annulation ne peut venir que du joueur, dans son bon
 *    droit : le facturer serait le punir d'avoir prévenu. Au-delà, le joueur n'avait plus la
 *    main — c'est le club qui a libéré le créneau, très probablement DEVANT l'absent, et le
 *    recours ne doit pas disparaître à cause de ce geste-là. Sans ce cas, le réflexe du
 *    comptoir (« il n'est pas venu, je libère ») effaçait définitivement le recours.
 *    `cancelledAt` inconnu ⇒ non (défaut sûr).
 * 4. `PENDING` → jamais : une tenue de place que personne n'a payée n'est pas une vente.
 */
export function noShowChargeable(
  reservation: NoShowCandidate,
  cancellationCutoffHours: number,
  now: Date = new Date(),
): boolean {
  // ⚠️ `?.getTime?.()` et pas `.getTime()` : la garde `Number.isFinite` juste dessous dit
  // l'intention — une date illisible n'est PAS facturable —, mais l'accès direct levait avant
  // de l'atteindre. Une date absente arrive dès qu'un appelant projette un sous-ensemble de
  // colonnes ; lever depuis un module PUR ferait tomber toute la liste des réservations du
  // club pour une ligne, là où le défaut sûr est de ne rien proposer sur cette ligne.
  const startMs = reservation.startTime?.getTime?.() ?? NaN;
  if (!Number.isFinite(startMs) || startMs > now.getTime()) return false;

  if (reservation.status === 'CONFIRMED') return true;
  if (reservation.status !== 'CANCELLED') return false;

  if (!reservation.cancelledAt) return false;
  const deadlineMs = startMs - Math.max(0, cancellationCutoffHours) * 3_600_000;
  return reservation.cancelledAt.getTime() > deadlineMs;
}
