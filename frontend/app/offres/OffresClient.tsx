'use client';
import { ContentShell } from '@/components/content/ContentShell';
import { PricingContent } from '@/components/platform/PricingContent';
import { useClub } from '@/lib/club/ClubProvider';
import { ClubOffersView } from './ClubOffersView';

// Sur un club : page « Nos offres » du club — son texte (édité dans /admin/pages) ET toutes
// ses formules en vente (abonnements + carnets), avec achat en ligne si le club l'a activé.
// Sur la plateforme : tarifs Palova — même contenu riche que /tarifs (une seule source).
export function OffresClient() {
  const { slug } = useClub();
  return (
    <ContentShell>
      {slug ? <ClubOffersView slug={slug} /> : <PricingContent />}
    </ContentShell>
  );
}
