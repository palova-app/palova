'use client';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { ChromelessControls } from '@/components/tournament/ChromelessControls';
import { DrawBoard } from '@/components/tournament/DrawBoard';

/**
 * Tableaux TMC côté J/A : même coquille plein écran que la table de marque
 * (`/me/refereeing/[id]`) — ✕ flottant, pas de ClubNav, push explicite (jamais back()).
 */
export default function RefereeDrawPage() {
  const params = useParams();
  const id = Array.isArray(params.id) ? params.id[0] : (params.id as string);
  const router = useRouter();
  const { token, ready } = useAuth();
  const { slug } = useClub();

  if (!ready || !token || !slug) return null;

  return (
    <div style={{ position: 'relative' }}>
      <ChromelessControls onClose={() => router.push('/me/refereeing')} />
      <DrawBoard mode="referee" slug={slug} tournamentId={id} token={token} />
    </div>
  );
}
