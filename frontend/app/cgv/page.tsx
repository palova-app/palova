import { ContentShell } from '@/components/content/ContentShell';
import { ClubPageView } from '@/components/content/ClubPageView';
import { PLATFORM_CGV } from '@/lib/platform/platformContent';
import { platformBodyFor } from '@/lib/platform/platformBody';

export default async function CgvPage() {
  return (
    <ContentShell>
      <ClubPageView pageKind="CGV" platformBody={await platformBodyFor(PLATFORM_CGV)} />
    </ContentShell>
  );
}
