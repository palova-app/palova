import { PlayerMembership } from '@/lib/api';

/**
 * Sépare les adhésions ACTIVE du joueur en club courant (celui du sous-domaine où l'on se
 * trouve) + le reste, dans l'ordre reçu du serveur (favoris d'abord — cf. GET /me/memberships).
 * Adhésions BLOCKED toujours exclues. `currentSlug` null (hôte plateforme) ⇒ `current` null,
 * aucun club n'est alors « courant ». Le plafond d'affichage et le dépli restent une
 * préoccupation du composant appelant (ProfileMenu), pas de ce helper.
 */
export function splitClubsForMenu(memberships: PlayerMembership[], currentSlug: string | null): {
  current: PlayerMembership | null;
  rest: PlayerMembership[];
} {
  const active = memberships.filter((m) => m.status === 'ACTIVE');
  const current = currentSlug ? active.find((m) => m.slug === currentSlug) ?? null : null;
  const rest = active.filter((m) => m.slug !== currentSlug);
  return { current, rest };
}
