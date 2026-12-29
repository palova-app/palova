import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { platformTitle } from '@/lib/seo/seo';
import { ContentShell } from '@/components/content/ContentShell';
import { FaqView } from '@/components/content/FaqView';

export async function generateMetadata(): Promise<Metadata> {
  return { title: platformTitle('FAQ') };
}

/**
 * FAQ plateforme (10 questions destinées aux gérants qui découvrent Palova). Sur un
 * hôte club, la FAQ du club vit sur /aide — même corpus, plus la recherche et les
 * coordonnées du club — donc /faq n'y a plus de contenu propre : redirection serveur,
 * temporaire (307, pas permanentRedirect) puisque la page pourrait revenir un jour.
 */
export default async function FaqPage() {
  const slug = (await headers()).get('x-club-slug');
  if (slug) redirect('/aide');
  return (
    <ContentShell>
      <FaqView />
    </ContentShell>
  );
}
