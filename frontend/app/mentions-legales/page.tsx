import { ContentShell } from '@/components/content/ContentShell';
import { ClubPageView } from '@/components/content/ClubPageView';
import { platformLegalText } from '@/lib/platform/legalTexts';
import { platformBodyFor } from '@/lib/platform/platformBody';

export default async function MentionsLegalesPage() {
  return (
    <ContentShell>
      <ClubPageView pageKind="MENTIONS_LEGALES" platformBody={await platformBodyFor(await platformLegalText('mentions-legales'))} />
    </ContentShell>
  );
}
