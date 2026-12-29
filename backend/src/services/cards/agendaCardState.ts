import crypto from 'crypto';

// Version de rendu de la carte OG d'un tournoi / d'un event : à incrémenter quand le VISUEL
// change, pour invalider le cache disque ET les aperçus WhatsApp (le hash — donc l'URL
// og:image et l'URL de partage ?s= — change avec). Patron : matchCardState.ts.
export const AGENDA_CARD_RENDER_VERSION = 'v3';

// Champs qui influencent le rendu de la carte. Toute évolution du visuel qui consomme un
// nouveau champ doit l'ajouter ici, sinon le cache servirait des cartes périmées.
export interface AgendaCardState {
  name: string;
  startTime: string; // ISO
  endTime: string | null; // ISO
  registrationDeadline: string; // ISO
  confirmedCount: number;
  capacity: number | null; // maxTeams (tournoi) | capacity (event) — null = illimité
  chips: string[];
  cancelled: boolean;
  accentColor: string;
}

/**
 * Forme canonique hachée. Exportée pour que le test puisse prouver que
 * `AGENDA_CARD_RENDER_VERSION` y figure : sans elle, bumper la constante n'invaliderait plus
 * rien et on servirait indéfiniment l'ancien visuel.
 */
export function canonicalAgendaCardState(s: AgendaCardState): string {
  return JSON.stringify({
    v: AGENDA_CARD_RENDER_VERSION,
    n: s.name,
    t: [s.startTime, s.endTime],
    d: s.registrationDeadline,
    c: [s.confirmedCount, s.capacity],
    chips: s.chips,
    x: s.cancelled,
    brand: s.accentColor,
  });
}

/** Hash court et stable de l'état visuel d'une épreuve (12 hex). Pur, déterministe. */
export function agendaCardStateHash(s: AgendaCardState): string {
  return crypto.createHash('md5').update(canonicalAgendaCardState(s)).digest('hex').slice(0, 12);
}

/**
 * Libellé de places de la carte. ⚠️ Miroir VOLONTAIRE de `heroPlacesLabel`
 * (`frontend/lib/tournament/tournament.ts`) : le backend ne peut pas importer le front, et la carte doit
 * dire exactement ce que dit le hero de la fiche. Toute évolution ici doit être portée là-bas
 * (même convention que SIDE_COLOR/SLOT_LABELS, dupliqués et commentés ailleurs dans le dépôt).
 */
export function cardPlacesLabel(confirmed: number, capacity: number | null): { text: string; urgent: boolean } | null {
  if (capacity == null) return null;
  const left = capacity - confirmed;
  if (left <= 0) return { text: 'Complet', urgent: false };
  if (left <= 5) return { text: `Plus que ${left} place${left > 1 ? 's' : ''}`, urgent: true };
  return { text: `${left} places restantes`, urgent: false };
}

/** Libellé de genre porté par la carte et le texte de partage. Miroir de GENDER_LABEL
 * (`frontend/lib/events/events.ts`) — même contrainte de duplication que cardPlacesLabel. */
export const GENDER_CARD_LABEL: Record<'MEN' | 'WOMEN' | 'MIXED', string> = {
  MEN: 'Messieurs', WOMEN: 'Dames', MIXED: 'Mixte',
};

/** Libellé de type d'event porté par la carte. Miroir de KIND_LABEL (`frontend/lib/events/events.ts`). */
export const KIND_CARD_LABEL: Record<'MELEE' | 'STAGE' | 'SOIREE' | 'INITIATION' | 'AUTRE', string> = {
  MELEE: 'Mêlée', STAGE: 'Stage', SOIREE: 'Soirée', INITIATION: 'Initiation', AUTRE: 'Événement',
};
