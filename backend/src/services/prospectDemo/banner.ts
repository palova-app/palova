import { isDemoSlug } from './markers';
import { PUBLIC_DEMO_SLUG } from './demoView';

export interface DemoBannerInfo {
  playerEmail: string;
  password: string;
  /** L'espace gérant se visite-t-il ? La démo générale seulement. */
  managerView: boolean;
  /** Qui regarde : le joueur vitrine, un visiteur côté gérant (lecture seule), ou personne de connu. */
  viewer: 'player' | 'manager' | null;
}

/**
 * Ce qu'affiche le bandeau de démonstration, ou `null` s'il ne doit pas s'afficher.
 *
 * ⚠️ **Trois conditions, toutes nécessaires** : le club est une démonstration, il a une ligne
 * `DemoClub` (donc un joueur vitrine connu), et `DEMO_PLAYER_PASSWORD` est configurée. Sans la
 * troisième, les comptes joueurs portent encore le mot de passe du STAFF — l'annoncer
 * reviendrait à publier celui du gérant, dont l'adresse se devine depuis l'URL.
 *
 * ⚠️ Pur, pour être testable : c'est la fonction qui décide si un mot de passe sort dans un
 * payload public.
 */
export function demoBannerFor(
  slug: string,
  row: { playerEmail: string } | null,
  playerPassword: string | undefined,
  viewerEmail?: string | null,
  demoVisit = false,
): DemoBannerInfo | null {
  if (!isDemoSlug(slug)) return null;
  if (!row) return null;
  if (!playerPassword) return null;
  const managerView = slug === PUBLIC_DEMO_SLUG;
  const isPlayer = !!viewerEmail && viewerEmail.trim().toLowerCase() === row.playerEmail.trim().toLowerCase();
  // ⚠️ Déjà connecté EN joueur vitrine : le bandeau n'a plus rien à proposer (audit du
  // 2026-12-02), SAUF là où l'espace gérant se visite — il propose alors l'autre côté.
  if (isPlayer && !managerView) return null;
  return {
    playerEmail: row.playerEmail, password: playerPassword, managerView,
    viewer: demoVisit ? 'manager' : isPlayer ? 'player' : null,
  };
}
