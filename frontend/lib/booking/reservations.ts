import { MyReservation, MyQuotaStatus } from '../api';

/** Vrai tant qu'on est à plus de `cutoffHours` du début. cutoff 0/absent = jusqu'au début. */
function withinWindow(startTimeIso: string, cutoffHours: number | undefined, now: number): boolean {
  const deadline = new Date(startTimeIso).getTime() - Math.max(0, cutoffHours ?? 0) * 3_600_000;
  return now <= deadline;
}

/**
 * Le viewer est-il TITULAIRE de la réservation ? Seule porte vers les actions réservées au
 * titulaire : annuler, éditer les joueurs/équipes, ouvrir ou fermer la partie — ce sont
 * exactement les mutations que le backend garde derrière `reservation.userId`.
 *
 * Le `=== true` est délibéré : les fixtures de test sont castées `as any`, donc TypeScript ne
 * garantit rien à l'exécution. Un payload sans le champ (vieux client, cache, fixture) dégrade
 * vers « joueur invité » — lecture seule + Quitter. Un « Quitter » à tort est rejeté par le
 * serveur (`ORGANIZER_CANNOT_LEAVE`) ; un « Annuler » à tort détruirait la résa d'un ami.
 *
 * NB : ne PAS dériver ce rôle de `participants.find(p => p.isOrganizer)` — c'est un autre flag.
 */
export function isReservationOwner(r: MyReservation): boolean {
  return r.viewerIsOrganizer === true;
}

/**
 * Le viewer peut-il quitter sa place ? Un titulaire ne quitte pas (il annule) ; le serveur
 * refuse d'ailleurs son départ (`ORGANIZER_CANNOT_LEAVE`), et une partie commencée est figée
 * (`MATCH_IN_PAST`).
 */
export function canLeaveReservation(r: MyReservation, now: number): boolean {
  return !isReservationOwner(r) && r.status !== 'CANCELLED' && new Date(r.startTime).getTime() > now;
}

/** Montant dû par le viewer : sa part s'il est invité, le total s'il est titulaire. */
export function displayedPrice(r: MyReservation): number {
  if (isReservationOwner(r)) return Number(r.totalPrice);
  return r.myShare != null ? r.myShare : Number(r.totalPrice);
}

/**
 * Montant affiché sur les cartes d'agenda : « 25€ », « 7,33€ ».
 * Virgule décimale (fr-FR) et pas de décimales inutiles — une part n'est pas toujours ronde,
 * là où un total de réservation l'est presque toujours.
 */
export function displayedPriceLabel(r: MyReservation): string {
  const value = displayedPrice(r);
  const amount = Number.isFinite(value) ? value : 0;
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(amount)}€`;
}

/** L'organisateur peut-il encore changer les joueurs ? (résa confirmée + délai non dépassé) */
export function isPlayerChangeOpen(r: MyReservation, now: number): boolean {
  return r.status === 'CONFIRMED' && withinWindow(r.startTime, r.resource.club.playerChangeCutoffHours, now);
}

/** L'organisateur peut-il encore annuler ? (résa non annulée + délai non dépassé) */
export function isCancellationOpen(r: MyReservation, now: number): boolean {
  return r.status !== 'CANCELLED' && withinWindow(r.startTime, r.resource.club.cancellationCutoffHours, now);
}

/** Phrase d'affichage de la politique d'annulation du club (lecture seule). */
export function cancellationPolicyLabel(cutoffHours: number | undefined, refunds: boolean): string {
  if (!cutoffHours || cutoffHours <= 0) return 'Annulation gratuite jusqu’au début.';
  const head = `Annulation gratuite jusqu’à ${cutoffHours} h avant le début.`;
  const tail = refunds ? 'Remboursement si vous annulez à temps.' : 'Aucun remboursement passé ce délai.';
  return `${head} ${tail}`;
}

/** Date + heure d'une échéance, dans le fuseau du club : « mer. 29 juil. à 18h00 ». */
function deadlineMoment(deadline: number, tz: string): string {
  const day = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz }).format(deadline);
  const hour = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(deadline).replace(':', 'h');
  return `${day} à ${hour}`;
}

/**
 * Temps restant avant la limite d'annulation, pour l'annoncer dans la pop-up de confirmation
 * (« il me reste combien de temps pour annuler ? »). Cutoff 0/absent = compte à rebours jusqu'au
 * début lui-même. null si le délai est déjà dépassé — en pratique la pop-up ne s'ouvre pas dans
 * ce cas, le bouton Annuler étant déjà désactivé par `isCancellationOpen`.
 *
 * Le compte à rebours est arrondi (« 3 h », « 5 j ») : il donne l'ordre de grandeur, pas la
 * date. On y adjoint donc TOUJOURS l'échéance absolue, dans le fuseau du club — c'est elle
 * qu'on note dans son agenda, et elle lève l'ambiguïté quand le joueur voyage.
 */
export function cancellationCountdownLabel(r: MyReservation, now: number): string | null {
  const cutoffHours = Math.max(0, r.resource.club.cancellationCutoffHours ?? 0);
  const deadline = new Date(r.startTime).getTime() - cutoffHours * 3_600_000;
  const diff = deadline - now;
  if (diff <= 0) return null;
  const time =
    diff < 3_600_000 ? `${Math.max(1, Math.ceil(diff / 60_000))} min` :
    diff < 48 * 3_600_000 ? `${Math.ceil(diff / 3_600_000)} h` :
    `${Math.ceil(diff / 86_400_000)} j`;
  const refund = r.resource.club.refundOnCancelWithinCutoff ? ' (avec remboursement)' : '';
  return `Il vous reste ${time} pour annuler, jusqu’au ${deadlineMoment(deadline, r.resource.club.timezone)}${refund}.`;
}

/**
 * Le quota du joueur « mord »-il pour la classification du créneau (pleines/creuses) ?
 * true ssi le compteur concerné existe et qu'il reste ≤ 1 réservation possible —
 * c'est le seul cas où BookingModal affiche le compteur (sinon : bruit).
 */
export function quotaBites(status: MyQuotaStatus | null | undefined, offPeak: boolean): boolean {
  const count = offPeak ? status?.offPeak : status?.peak;
  return !!count && count.limit - count.used <= 1;
}

/**
 * Réduit le statut de quota aux seules classes « qui mordent » (reste ≤ 1) — pour les
 * affichages permanents (Réserver, Mes réservations) où montrer un compteur « 0/10 » en
 * continu est du bruit. Une classe confortable est remise à null (QuotaStatus masque déjà
 * les classes nulles) → seules les jauges tendues s'affichent, en coral au plafond.
 * Renvoie null si aucune classe n'est tendue : la rangée entière est alors masquée.
 * NB : ne PAS utiliser pour la jauge de BookingModal, qui reste gatée sur la classe du
 * créneau en cours (`quotaBites(status, isOffPeak)`).
 */
export function tightQuotaOnly(status: MyQuotaStatus | null | undefined): MyQuotaStatus | null {
  if (!status) return null;
  const peak = quotaBites(status, false) ? status.peak : null;
  const offPeak = quotaBites(status, true) ? status.offPeak : null;
  return peak || offPeak ? { ...status, peak, offPeak } : null;
}
