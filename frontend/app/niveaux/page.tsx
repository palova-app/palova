import type { Metadata } from 'next';
import { CANONICAL_ROOT } from '@/lib/access/roots';
import { platformTitle } from '@/lib/seo/seo';
import { ContentShell } from '@/components/content/ContentShell';
import { LevelGridBoard } from '@/components/player/LevelGridBoard';

/**
 * Grille des 8 niveaux de padel — page de contenu, servie à l'identique sur l'hôte
 * plateforme et sur chaque hôte club (le chrome `ContentShell` porte le logo du club).
 *
 * ⚠️ `canonical` vers la racine canonique QUEL QUE SOIT L'HÔTE : le texte est le même sur les
 * N sous-domaines club, et sans ça on publie N copies du même contenu. Même raison que le
 * canonical des fiches de tournoi (2026-08-04) — d'où l'URL en dur ici, là où `canonicalFor`
 * sert justement à canoniser SUR le sous-domaine du club.
 */
export const metadata: Metadata = {
  title: platformTitle('Les 8 niveaux de padel'),
  description:
    'Débutant, Confirmé, Élite : les 8 paliers du padel, leurs critères de jeu et leur équivalence en compétition.',
  alternates: { canonical: `https://${CANONICAL_ROOT}/niveaux` },
};

export default function NiveauxPage() {
  return (
    <ContentShell maxWidth={1080}>
      <LevelGridBoard />
    </ContentShell>
  );
}
