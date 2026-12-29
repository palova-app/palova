// Constantes, types et aides de ReservationService, extraits de `reservation.service.ts`
// le 2026-10-13 pour être partagés par ses fichiers.
import { Prisma, ReservationType } from '@prisma/client';
import { slotPriceCents, OffPeakHours } from '../caisse/pricing';
import { capacityOf } from '../../utils/courtType';
import { HOLD_TTL_SECONDS } from './holdWindow';
import { type OpenMatchGenderValue } from '../match/matchTeams';


export interface HoldSlotParams {
  /** Internal worker context; never forwarded from public routes. */
  waitlist?: import('../waitlist/waitlistAccess').WaitlistHold;
  resourceId: string;
  userId: string;
  startTime: Date;
  endTime: Date;
  partnerUserIds?: string[];               // partenaires invités (membres du club)
  visibility?: 'PRIVATE' | 'PUBLIC';       // PUBLIC = partie ouverte (rejoignable)
  targetLevelMin?: number | null;          // fourchette de niveau cible (parties ouvertes)
  targetLevelMax?: number | null;
}

export const HOLD_EXPIRY_MS = HOLD_TTL_SECONDS * 1000;
// Anti-abus (script qui martèle /hold) : généreux pour un joueur qui compare plusieurs
// créneaux à la suite, bloque une boucle automatisée. N'affecte jamais la pointe légitime
// à l'ouverture (chaque joueur ne compte que ses PROPRES appels).
export const HOLD_RATE_LIMIT_MAX = 20;
export const HOLD_RATE_LIMIT_WINDOW_SEC = 60;
// Tolérance sur « pas de réservation dans le passé » : couvre l'écart d'horloge client et la
// latence réseau d'une demande légitime partie juste avant la bascule d'un créneau. Assez
// court pour n'ouvrir aucune fenêtre utile (le gain d'une résa 2 min dans le passé est nul).
export const PAST_SLOT_GRACE_MS = 2 * 60 * 1000;
// Profondeur de l'historique servi à « Mon agenda ». Le `take: 500` reste en garde-fou, mais
// c'est cette borne qui rend le coût prévisible maintenant que la requête couvre aussi les
// créneaux où le joueur n'est que participant.
export const AGENDA_WINDOW_DAYS = 365;

/**
 * Dû du TERRAIN en centimes pour une réservation déjà chargée : prix de la résa, sinon
 * tarif du créneau (heures pleines/creuses) pour un COURT.
 * ⚠️ SOURCE UNIQUE du plafond « on n'encaisse jamais plus que le terrain » : le comptoir
 * (`addPayment`) ET le débit d'absence (`POST /reservations/:id/no-show-charge`, via
 * `outstandingCourtCents`) doivent tomber sur le même centime. Deux calculs jumeaux
 * dériveraient — la caisse refuserait au centime près un trop-perçu que le débit
 * off-session laisserait passer, sur la CARTE du joueur (même famille de piège que les
 * « DEUX grilles jumelles » des horaires).
 * ⚠️ Fonction de MODULE, pas un membre statique : `private static` sur la classe casse le
 * `(ReservationService as jest.Mock)` de `stripe.webhook.test.ts` (un membre privé rend
 * `typeof ReservationService` incompatible avec tout).
 */
export function courtDueCentsOf(reservation: {
  totalPrice: unknown;
  type: string;
  startTime: Date;
  endTime: Date;
  resource: { price: unknown; offPeakPrice: unknown; club: { offPeakHours: unknown; timezone: string } };
}): number {
  const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const declared = Math.round(num(reservation.totalPrice) * 100);
  if (declared > 0 || reservation.type !== 'COURT') return declared;
  return slotPriceCents(
    reservation.resource.club.offPeakHours as OffPeakHours | null,
    reservation.startTime, reservation.endTime, reservation.resource.club.timezone,
    Math.round(num(reservation.resource.price) * 100),
    reservation.resource.offPeakPrice != null ? Math.round(num(reservation.resource.offPeakPrice) * 100) : null,
  );
}

/**
 * Ce que le comptoir décide en créant un créneau. Nommé (et non plus inline) parce que la
 * version MULTI-TERRAINS le reprend champ pour champ, moins le terrain : deux listes
 * recopiées dériveraient au premier champ ajouté.
 */
export interface AdminCreateReservationParams {
  clubId: string;
  resourceId: string;
  date: string;       // YYYY-MM-DD (heure locale du club)
  startTime: string;  // HH:mm
  endTime: string;    // HH:mm
  type: ReservationType;
  title?: string;
  memberUserId?: string;
  price?: number;
  /** Créneau OFFERT : 0 € DÉCIDÉ + motif écrit dans la note interne. Exclusif avec `price`. */
  free?: { reason: string };
  /** Note interne — visible du staff seulement, jamais d'un DTO public. */
  notes?: string;
  /** Joueurs posés sur le terrain en plus du titulaire (padel : 4 places au total). */
  playerUserIds?: string[];
  /** Prévenir les joueurs par email. Défaut : true dès qu'il y a quelqu'un à prévenir. */
  notify?: boolean;
  /** Simple ou double (tennis, badminton, pickleball). Absent = défaut du sport. COURT seulement. */
  playFormat?: string;
  /**
   * Ouvrir les places restantes dans la foulée de la création — la partie devient rejoignable.
   * ⚠️ Passe par `setReservationVisibility`, JAMAIS par une écriture directe de `visibility` :
   * c'est lui qui valide le roster d'une partie genrée et qui refige les parts.
   * ⚠️ Exige un TITULAIRE : sans organisateur, une partie ouverte n'a ni hôte ni clé de
   * répartition du prix (`OPEN_MATCH_NEEDS_HOLDER`).
   */
  openMatch?: {
    targetLevelMin?: number | null;
    targetLevelMax?: number | null;
    matchGender?: OpenMatchGenderValue | null;
    competitive?: boolean;
  };
  lessonParams?: {
    coachId: string;
    capacity: number;
    lessonKind: 'INDIVIDUAL' | 'COLLECTIVE';
    allowSelfEnroll: boolean;
  };
}

/**
 * Le sport de cette ressource se loue-t-il EN ENTIER (simulateur de golf) ? Lu par toute
 * répartition des parts : l'organisateur doit alors tout (cf. `matchShares.ts`).
 */
export function soldWholeOf(resource: { clubSport?: { sport?: { soldWhole?: boolean } | null } | null } | null | undefined): boolean {
  return resource?.clubSport?.sport?.soldWhole === true;
}

/** Ce qu'il faut à la répartition du prix : le nombre de PLACES et « loué en entier ». */
export type ShareResource = { attributes: Prisma.JsonValue; clubSport: { sport: { key: string; soldWhole?: boolean } } | null };
export const shareRuleOf = (resource: ShareResource, playFormat: string | null | undefined) => ({
  capacity: capacityOf(resource.clubSport?.sport?.key, resource.attributes, playFormat),
  whole: soldWholeOf(resource),
});
