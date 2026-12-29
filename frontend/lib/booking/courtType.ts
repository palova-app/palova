import { IconName } from '@/components/ui/Icon';
import { sportHasTeams } from '@/lib/level/level';

export type Coverage = 'indoor' | 'outdoor' | 'semi';

/**
 * Couverture et format (Double/Single) ont-ils un sens pour ce sport ? Pas pour un simulateur
 * de golf. Sport INCONNU (payload qui ne porte pas la clé) ⇒ oui : on garde l'affichage d'avant
 * plutôt que de retirer la couverture de tous les terrains d'un coup.
 */
export function hasCourtAttributes(sportKey: string | null | undefined): boolean {
  return sportKey == null || sportHasTeams(sportKey);
}

/** Couverture du terrain (attributes.coverage). Absent ⇒ Extérieur (rétrocompat). */
export function coverageType(coverage?: Coverage): { label: string; icon: IconName; color: string } {
  switch (coverage) {
    case 'indoor': return { label: 'Intérieur', icon: 'indoor', color: '#5e93da' };
    case 'semi':   return { label: 'Semi-couvert', icon: 'home', color: '#7aa889' };
    default:       return { label: 'Extérieur', icon: 'sun', color: '#ef9f6a' };
  }
}

export const COVERAGE_OPTIONS = [
  { value: 'indoor',  label: 'Intérieur' },
  { value: 'outdoor', label: 'Extérieur' },
  { value: 'semi',    label: 'Semi-couvert' },
] as const;

/** Badge éclairage (attributes.lighting). */
export const LIGHTING_BADGE = { label: 'Éclairage', icon: 'bolt' as IconName, color: '#e6b84d' };

/**
 * Le badge Éclairage n'est utile que pour DISTINGUER des terrains — si tous ceux du
 * groupe affiché ont l'éclairage, l'afficher partout n'apporte rien (bruit visuel).
 * Vrai dès qu'au moins un terrain du groupe n'a pas l'éclairage.
 */
export function lightingIsInformative(resources: { attributes?: { lighting?: boolean } }[]): boolean {
  return resources.some((r) => r.attributes?.lighting !== true);
}

/** Format du terrain (attributes.format) : double (standard) / single (2 joueurs). */
export function courtFormat(format?: string): string | null {
  return format === 'single' ? 'Single' : null; // on n'affiche un badge que pour les single
}

/** Couleur du badge format « single » (violet). */
export const SINGLE_COLOR = '#bda6ff';

/** Nombre de joueurs selon le format du terrain (attributes.format). */
export function playerCount(format?: string): number {
  return format === 'single' ? 2 : 4;
}

export const COURT_FORMATS = [
  { value: 'double', label: 'Double' },
  { value: 'single', label: 'Single' },
] as const;

/** Simple ou double, choisi par le joueur EN RÉSERVANT (`Reservation.playFormat`). */
export type PlayFormat = 'SINGLE' | 'DOUBLE';

/**
 * Les sports où le MÊME terrain sert en simple et en double : le joueur choisit.
 * ⚠️ Miroir de `backend/src/utils/courtType.ts`, gardé aligné par un test qui LIT ce fichier.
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
 * Capacité d'une partie : sport, format du TERRAIN et choix du joueur. Distinct de playerCount
 * (sémantique padel). ⚠️ `playFormat` OBLIGATOIRE (même `null`) — `null` = la règle d'avant le
 * choix, pour les réservations déjà posées. Même calcul que le serveur.
 */
export function capacityFor(sportKey: string | undefined, format: string | undefined, playFormat: PlayFormat | string | null | undefined): number {
  if (format === 'single') return 2;
  if (hasFormatChoice(sportKey) && (playFormat === 'SINGLE' || playFormat === 'DOUBLE')) {
    return playFormat === 'DOUBLE' ? 4 : 2;
  }
  switch (sportKey) {
    case 'tennis':
    case 'squash':     return 2;
    case 'padel':
    case 'pickleball': return 4;   // double par défaut
    default:           return format === 'single' ? 2 : 4;
  }
}

/**
 * Nombre de PLACES d'une ressource à la caisse : sa capacité (sport + format), ou UNE seule
 * place quand le sport se loue en entier (simulateur de golf) — celui qui réserve paie tout.
 * ⚠️ Jamais `playerCount` (sémantique padel : 4 places sur un court de tennis en simple).
 */
export function placesOf(
  resource: { attributes?: Record<string, unknown> | null; clubSport?: { sport?: { key?: string; soldWhole?: boolean } | null } | null } | null | undefined,
  playFormat: PlayFormat | string | null | undefined,
): number {
  if (!resource) return 4;
  if (resource.clubSport?.sport?.soldWhole) return 1;
  const format = typeof resource.attributes?.format === 'string' ? resource.attributes.format : undefined;
  return capacityFor(resource.clubSport?.sport?.key, format, playFormat);
}
