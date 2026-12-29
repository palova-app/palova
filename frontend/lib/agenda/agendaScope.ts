// Portée de « Mon agenda » : le joueur choisit s'il voit le club courant seul ou tous ses clubs.
// Miroir de lib/booking/reserveView.ts (préférence d'affichage mémorisée par club). Aucune dépendance React.
//
// Le défaut est « tous mes clubs » : l'agenda appartient au joueur, pas au club sur le
// sous-domaine duquel il se trouve. Sur l'hôte plateforme il n'y a pas de choix du tout.

import { showsPlatformDoors } from '@/lib/access/platformDoors';

export type AgendaScope = 'club' | 'all';

/** Clé localStorage de la portée préférée, scopée au club (comme palova:reserve-view:<clubId>). */
export const AGENDA_SCOPE_KEY = (clubId: string) => `palova:agenda-scope:${clubId}`;

export const DEFAULT_AGENDA_SCOPE: AgendaScope = 'all';

/** Normalise une valeur brute de stockage ; toute autre chaîne retombe sur le défaut. */
export function parseScope(raw: string | null | undefined): AgendaScope {
  return raw === 'club' || raw === 'all' ? raw : DEFAULT_AGENDA_SCOPE;
}

/**
 * Lecture de la préférence. À n'appeler que dans un effet, jamais dans un initializer d'état :
 * le serveur n'a pas de localStorage et le premier rendu doit rester identique des deux côtés.
 * localStorage indisponible (Safari privé) → défaut, sans planter.
 */
export function readScope(clubId: string): AgendaScope {
  try {
    return parseScope(window.localStorage.getItem(AGENDA_SCOPE_KEY(clubId)));
  } catch {
    return DEFAULT_AGENDA_SCOPE;
  }
}

/**
 * Portée EFFECTIVE : la préférence du joueur, sauf quand le club a fermé ses portes vers Palova
 * (`showPlatformLinks: false`) — le mur cloisonne alors l'agenda à ce club, et le sélecteur
 * disparaît (décision d'Emil, 2026-08-23).
 *
 * ⚠️ POINT DE PASSAGE UNIQUE de ses DEUX consommateurs : la page `/me/reservations` (ce qui
 * s'affiche) et le compteur « Mon agenda » de `ClubNav` (la pastille). Les laisser calculer
 * chacun de leur côté ferait diverger la pastille et le compteur d'onglet — deux composants
 * séparés, aucun test unitaire ne le verrait. Même famille que les « DEUX grilles jumelles »
 * des horaires.
 *
 * ⚠️ Défaut OUVERT, comme `showsPlatformDoors` : club `null` (hôte plateforme) ou champ absent
 * (payload partiel) laissent la préférence du joueur intacte. Cloisonner par défaut cacherait
 * à un joueur ses réservations chez ses autres clubs, en silence.
 *
 * ⚠️ La préférence STOCKÉE n'est jamais réécrite : mur rouvert, le joueur retrouve son choix.
 */
export function effectiveScope(
  stored: AgendaScope,
  club: { showPlatformLinks?: boolean } | null | undefined,
): AgendaScope {
  return showsPlatformDoors(club) ? stored : 'club';
}

export function writeScope(clubId: string, scope: AgendaScope): void {
  try {
    window.localStorage.setItem(AGENDA_SCOPE_KEY(clubId), scope);
  } catch {
    /* stockage indisponible : la préférence vaut pour la session, sans erreur visible */
  }
}
