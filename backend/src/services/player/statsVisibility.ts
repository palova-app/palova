import { StatsVisibility } from '@prisma/client';

export interface CanViewStatsInput {
  viewerId: string;
  targetId: string;
  visibility: StatsVisibility;
  blockedEitherWay: boolean;
  areConfirmedFriends: boolean;
  sharesActiveClub: boolean;
}

/**
 * Le viewer voit-il les stats du target ? Fonction PURE : tous les faits (blocage, amitié,
 * club actif commun) sont déjà résolus par l'appelant (playerProfile.service.ts). Le blocage
 * prime sur tout, y compris PALOVA. Le viewer est toujours authentifié (authMiddleware sur
 * toutes les routes qui appellent ceci) : PALOVA ne distingue donc que « bloqué » de « pas
 * bloqué », jamais d'anonyme.
 */
export function canViewStats(input: CanViewStatsInput): boolean {
  const { viewerId, targetId, visibility, blockedEitherWay, areConfirmedFriends, sharesActiveClub } = input;
  if (viewerId === targetId) return true;
  if (blockedEitherWay) return false;
  switch (visibility) {
    case 'NOBODY': return false;
    case 'FRIENDS': return areConfirmedFriends;
    case 'CLUB_MEMBERS': return sharesActiveClub;
    case 'PALOVA': return true;
  }
}
