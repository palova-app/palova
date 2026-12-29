import type { Metadata } from 'next';
import { platformTitle } from '@/lib/seo/seo';
import { ContentShell } from '@/components/content/ContentShell';
import { PricingContent } from '@/components/platform/PricingContent';

export const metadata: Metadata = {
  title: platformTitle('Tarifs'),
  description: 'Palova est gratuit pour les clubs : aucun abonnement, toutes les fonctionnalités, sans engagement.',
};

// Tarifs Palova (B2B) — toujours le contenu plateforme, y compris depuis un club.
// (/offres rend le même PricingContent sur l'hôte plateforme ; sur un club, sa page « Nos offres ».)
export default function TarifsPage() {
  return (
    <ContentShell>
      <PricingContent />
    </ContentShell>
  );
}
