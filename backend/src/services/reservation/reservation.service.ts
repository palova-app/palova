import { ReservationPayments } from './payments';

// Ré-export de ce que ce module exportait avant le découpage du 2026-10-13.
export { AdminCreateReservationParams } from './reservationShared';

// ReservationService est découpé par sujet en une chaîne de classes (fichiers voisins) :
// core → cancel → hold → adminParticipants → ownPlayers → adminCreate → series → listings → payments.
// Les appelants n'ont pas changé : `new ReservationService()`, mêmes méthodes.
export class ReservationService extends ReservationPayments {}
