/**
 * Nombre de joueurs d'un terrain selon son format (Resource.attributes.format) :
 * single = 2, sinon double = 4. Miroir de frontend/lib/booking/courtType.ts:playerCount.
 */
export function playerCount(format?: string): number {
  return format === 'single' ? 2 : 4;
}

/** Simple ou double, choisi par le joueur EN RÉSERVANT (`Reservation.playFormat`). */
export type PlayFormat = 'SINGLE' | 'DOUBLE';

/**
 * Les sports où le MÊME terrain sert en simple et en double : le joueur choisit. Le padel (4) et
 * le squash (2) n'ont pas ce choix. Liste EXPLICITE, jamais « tout sauf ».
 * ⚠️ Miroir client `frontend/lib/booking/courtType.ts`, gardé aligné par un test qui LIT ce fichier.
 */
export const FORMAT_CHOICE_SPORTS = ['tennis', 'badminton', 'pickleball'] as const;

export function hasFormatChoice(sportKey?: string | null): boolean {
  return (FORMAT_CHOICE_SPORTS as readonly string[]).includes(sportKey ?? '');
}

/** Le choix proposé d'avance : simple au tennis et au badminton, double au pickleball. */
export function defaultPlayFormat(sportKey?: string | null): PlayFormat | null {
  if (!hasFormatChoice(sportKey)) return null;
  return sportKey === 'pickleball' ? 'DOUBLE' : 'SINGLE';
}

/**
 * Capacité d'une partie : le sport, le format du TERRAIN et le choix du joueur.
 *
 * ⚠️ `playFormat` est OBLIGATOIRE (même `null`) : le compilateur désigne ainsi chaque appel, et
 * aucun ne peut oublier le choix du joueur. `null` = la règle d'avant le 2026-09-28, pour que les
 * réservations existantes ne changent ni de capacité ni de parts.
 */
export function capacityFor(sportKey: string | undefined, format: string | undefined, playFormat: PlayFormat | string | null | undefined): number {
  if (format === 'single') return 2;   // un double ne tient pas sur un court simple
  if (hasFormatChoice(sportKey) && (playFormat === 'SINGLE' || playFormat === 'DOUBLE')) {
    return playFormat === 'DOUBLE' ? 4 : 2;
  }
  // Règle d'avant le choix : au tennis et au squash le SPORT gagne sur le format du court.
  switch (sportKey) {
    case 'tennis':
    case 'squash':     return 2;
    case 'padel':
    case 'pickleball': return 4;   // double par défaut
    default:           return format === 'single' ? 2 : 4;
  }
}

/**
 * Capacité d'une PARTIE d'après le sport et les attributs du terrain — le nombre de places
 * réellement en vente.
 *
 * ⚠️ `capacityFor`, JAMAIS `playerCount` sur un chemin multi-sports : `playerCount` est de
 * sémantique padel (défaut 4) et annoncerait **4 places sur un court de tennis**, dont le prix
 * serait divisé en 4 — et `Resource.attributes.format` n'est réglable depuis AUCUN écran
 * d'admin, donc le club n'aurait aucun moyen de corriger. Les deux fonctions coïncident sur le
 * padel et sur tout terrain déclaré `single` : le passage de l'une à l'autre ne change donc
 * RIEN au padel (garde dans `courtType.test.ts`).
 */
export function capacityOf(sportKey: string | undefined | null, attributes: unknown, playFormat: PlayFormat | string | null | undefined): number {
  return capacityFor(sportKey ?? undefined, (attributes as { format?: string } | null)?.format, playFormat);
}

/**
 * Valide le choix simple/double demandé pour une réservation. Lève `VALIDATION_ERROR` sur un
 * sport sans choix (padel, squash…), sur une valeur inconnue, ou sur un DOUBLE posé sur un court
 * déclaré `single` (un double n'y tient pas).
 */
export function assertPlayFormat(requested: unknown, sportKey: string | undefined | null, courtFormat: string | undefined): PlayFormat {
  if (requested !== 'SINGLE' && requested !== 'DOUBLE') throw new Error('VALIDATION_ERROR');
  if (!hasFormatChoice(sportKey)) throw new Error('VALIDATION_ERROR');
  if (requested === 'DOUBLE' && courtFormat === 'single') throw new Error('VALIDATION_ERROR');
  return requested;
}
