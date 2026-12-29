import { ContentShell } from '@/components/content/ContentShell';
import { ClubPageView } from '@/components/content/ClubPageView';
import { PLATFORM_CONFIDENTIALITE } from '@/lib/platform/platformContent';
import { platformBodyFor } from '@/lib/platform/platformBody';

export default async function ConfidentialitePage() {
  return (
    <ContentShell>
      <ClubPageView pageKind="CONFIDENTIALITE" platformBody={await platformBodyFor(PLATFORM_CONFIDENTIALITE)} />
    </ContentShell>
  );
}
