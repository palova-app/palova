'use client';
import { useParams } from 'next/navigation';
import { DrawTv } from '@/components/tournament/DrawTv';

/**
 * Écran TV public d'un tournoi : URL SANS connexion à ouvrir sur la télé du club
 * (tableaux/scores en grand, rotation et rafraîchissement automatiques). Route
 * « chrome minimal » (cf. isChromelessRoute) — pas de footer ni bannières.
 */
export default function TournamentTvPage() {
  const params = useParams();
  const id = Array.isArray(params.id) ? params.id[0] : (params.id as string);
  return <DrawTv tournamentId={id} />;
}
