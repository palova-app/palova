import { ContentShell } from '@/components/content/ContentShell';
import { Markdown } from '@/components/ui/Markdown';
import { platformLegalText } from '@/lib/platform/legalTexts';

// CGU de la plateforme : identiques sur l'hôte plateforme et les sous-domaines club
// (le joueur d'un club est aussi utilisateur de Palova).
export default async function CguPage() {
  return (
    <ContentShell>
      <Markdown>{await platformLegalText('cgu')}</Markdown>
    </ContentShell>
  );
}
