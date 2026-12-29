'use client';
import { useClub } from '@/lib/club/ClubProvider';
import PlatformLanding from '@/components/platform/PlatformLanding';
import { Screen } from '@/components/ui/Screen';
import { ClubNav } from '@/components/layout/ClubNav';
import { ClubHouse } from '@/components/clubhouse/ClubHouse';
import { ClubFallback } from '@/components/club/ClubFallback';

export function HomeClient() {
  const { slug, club, loading } = useClub();
  // Plateforme (palova.fr) → accueil adaptatif ; sous-domaine club → Club-house (vitrine du club).
  if (!slug) return <PlatformLanding />;
  // Chargement, panne de l'API ou club inexistant : trois messages distincts, un seul écran.
  if (loading || !club) return <ClubFallback />;
  return (
    <Screen>
      <div style={{ paddingBottom: 40 }}>
        <ClubNav club={club} />
        <ClubHouse club={club} />
      </div>
    </Screen>
  );
}
