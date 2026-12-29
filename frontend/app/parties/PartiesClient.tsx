'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { clubHasOpenMatchSport } from '@/lib/booking/sport';
import { OpenMatches } from '@/components/match/OpenMatches';
import { ClubFallback } from '@/components/club/ClubFallback';

// /parties = découverte des parties ouvertes du club, VISIBLE DE TOUS (membre, non-membre,
// anonyme). Réservée aux sports qui ouvrent des parties — padel ET tennis depuis le
// 2026-08-22 (`sportHasOpenMatches`) : un club sans aucun de ces sports n'a pas d'onglet
// Parties ; un accès direct (bookmark / lien profond) est redirigé vers l'accueil du club.
export function PartiesClient() {
  const { club, loading } = useClub();
  const { th } = useTheme();
  const router = useRouter();

  const noMatches = !!club && !clubHasOpenMatchSport(club);
  useEffect(() => { if (noMatches) router.replace('/'); }, [noMatches, router]);

  if (loading || !club) return <ClubFallback />;
  if (noMatches) return <div style={{ minHeight: '100vh', background: th.bg }} />;
  return <OpenMatches club={club} />;
}
