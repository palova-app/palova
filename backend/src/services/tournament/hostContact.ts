import { RefereeContactPolicy } from '@prisma/client';

export const CONTACT_POLICIES: readonly RefereeContactPolicy[] = ['ALWAYS', 'AFTER_DEADLINE', 'NEVER'];

/**
 * Contactabilité d'un « hôte » d'épreuve — juge-arbitre d'un tournoi OU organisateur d'un event.
 * Fonction PURE, volontairement sans accès base : elle reçoit l'adhésion déjà chargée.
 *
 * Ordre des portes, à ne pas inverser :
 *   1. adhésion ACTIVE — un membre bloqué/parti n'est joignable par personne ;
 *   2. `facet` = kill-switch : décocher la facette coupe le contact même si la mission
 *      (refereeUserId / organizerUserId) reste posée ;
 *   3. politique personnelle : NEVER refuse, AFTER_DEADLINE n'ouvre qu'une fois les
 *      inscriptions closes, ALWAYS accepte.
 *
 * `facet` est passé par l'appelant (isReferee côté tournoi, isOrganizer côté event) : c'est
 * le seul point de divergence entre les deux usages, d'où le paramètre plutôt que deux copies.
 */
export function hostContactable(
  m: { status: string; facet: boolean; policy: RefereeContactPolicy } | null | undefined,
  registrationDeadline: Date,
  now: Date,
): boolean {
  if (!m || m.status !== 'ACTIVE' || !m.facet) return false;
  if (m.policy === 'NEVER') return false;
  if (m.policy === 'AFTER_DEADLINE') return now >= registrationDeadline;
  return true;
}

/**
 * Colonnes du réglage de contact — une seule définition pour les deux facettes, et surtout
 * pour les DEUX services : un `select` recopié à la main finirait par diverger, et un champ
 * oublié rendrait le canal `undefined` en production sans qu'aucun test ne bronche
 * (`prismaMock` ignore le `select`).
 */
export const HOST_CONTACT_SELECT = {
  refereeContactPolicy: true,
  refereeContactMessaging: true,
  refereeContactPhone: true,
  refereeContactEmail: true,
} as const;

export interface HostContactRow {
  refereeContactPolicy: RefereeContactPolicy;
  refereeContactMessaging: boolean;
  refereeContactPhone: string | null;
  refereeContactEmail: string | null;
}

/** Canaux ouverts par l'hôte. Tout à `false`/`null` = injoignable, quelle que soit la politique. */
export interface HostChannels {
  messaging: boolean;
  phone: string | null;
  email: string | null;
}

export function hostChannels(m: HostContactRow): HostChannels {
  return {
    messaging: m.refereeContactMessaging,
    phone: m.refereeContactPhone,
    email: m.refereeContactEmail,
  };
}

/** Vrai dès qu'au moins un canal est ouvert — une coordonnée renseignée vaut case cochée. */
export function hasOpenChannel(c: HostChannels): boolean {
  return c.messaging || c.phone !== null || c.email !== null;
}

/** Réglage complet rendu à l'hôte dans son espace (canaux + fenêtre). */
export function hostContactSettings(m: HostContactRow) {
  return { policy: m.refereeContactPolicy, ...hostChannels(m) };
}
