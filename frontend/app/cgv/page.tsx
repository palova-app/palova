import { ContentShell } from '@/components/content/ContentShell';
import { ClubPageView } from '@/components/content/ClubPageView';
import { platformLegalText } from '@/lib/platform/legalTexts';
import { platformBodyFor } from '@/lib/platform/platformBody';

export default async function CgvPage() {
  return (
    <ContentShell>
      <ClubPageView pageKind="CGV" platformBody={await platformBodyFor(await platformLegalText('cgv'))} />
    </ContentShell>
  );
}
