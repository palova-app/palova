'use client';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { ChromelessControls } from '@/components/tournament/ChromelessControls';
import { MarkTable } from '@/components/tournament/MarkTable';

/**
 * Gestion des binômes côté J/A : même composant partagé que le back-office (`MarkTable`,
 * `mode="referee"` scopé par `slug`), monté plein écran derrière un bouton fermer flottant —
 * pas de ClubNav ici, le J/A est au bord du terrain, pas en train de naviguer le club.
 */
export default function RefereeMarkTablePage() {
  const params = useParams();
  const id = Array.isArray(params.id) ? params.id[0] : (params.id as string);
  const router = useRouter();
  const { token, ready } = useAuth();
  const { slug } = useClub();

  if (!ready || !token || !slug) return null;

  return (
    <div style={{ position: 'relative' }}>
      {/* push explicite vers la route parente, jamais router.back() : le J/A peut arriver ici
          par un lien direct/marque-page/raccourci PWA, sans entrée d'historique préalable —
          back() serait alors un no-op qui le laisserait bloqué sans aucune autre chrome. */}
      <ChromelessControls onClose={() => router.push('/me/refereeing')} />
      <MarkTable mode="referee" slug={slug} tournamentId={id} token={token} memberSearchSlug={slug} />
    </div>
  );
}
