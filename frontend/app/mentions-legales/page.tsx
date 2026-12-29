import { ContentShell } from '@/components/content/ContentShell';
import { ClubPageView } from '@/components/content/ClubPageView';
import { PLATFORM_MENTIONS } from '@/lib/platform/platformContent';
import { platformBodyFor } from '@/lib/platform/platformBody';

export default async function MentionsLegalesPage() {
  return (
    <ContentShell>
      <ClubPageView pageKind="MENTIONS_LEGALES" platformBody={await platformBodyFor(PLATFORM_MENTIONS)} />
    </ContentShell>
  );
}
