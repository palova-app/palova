'use client';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { ChromelessControls } from '@/components/tournament/ChromelessControls';
import { MarkTable } from '@/components/tournament/MarkTable';

/**
 * Gestion des binômes côté staff : même composant partagé que l'espace J/A (`MarkTable`,
 * `mode="staff"` scopé par `clubId`), monté plein écran derrière un bouton fermer flottant.
 */
export default function AdminMarkTablePage() {
  const params = useParams();
  const id = Array.isArray(params.id) ? params.id[0] : (params.id as string);
  const router = useRouter();
  const { token, ready } = useAuth();
  const { club, slug } = useClub();

  if (!ready || !token || !club || !slug) return null;

  return (
    <div style={{ position: 'relative' }}>
      {/* push explicite vers la route parente, jamais router.back() : cohérence avec la page
          J/A (cf. son commentaire) même si la sidebar admin reste ici un filet de secours. */}
      <ChromelessControls onClose={() => router.push('/admin/tournaments')} />
      <MarkTable mode="staff" clubId={club.id} tournamentId={id} token={token} memberSearchSlug={slug} />
    </div>
  );
}
