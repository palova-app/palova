import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { platformTitle } from '@/lib/seo/seo';
import { CANONICAL_ROOT } from '@/lib/access/roots';
import { topicBySlug, topicPath } from '@/lib/club/topicPages';
import { TopicPage } from '@/components/platform/landing/TopicPage';

type Props = { params: Promise<{ sujet: string }> };

// ⚠️ Adresses ABSOLUES, comme la vitrine : l'app ne pose pas de `metadataBase`.
const OG_IMAGE = `https://${CANONICAL_ROOT}/vitrine/og.jpg`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const topic = topicBySlug((await params).sujet);
  if (!topic) return {};
  const url = `https://${CANONICAL_ROOT}${topicPath(topic.slug)}`;
  return {
    title: platformTitle(topic.seoTitle),
    description: topic.description,
    alternates: { canonical: url },
    openGraph: {
      title: topic.title,
      description: topic.description,
      url,
      type: 'website',
      images: [{ url: OG_IMAGE, width: 1200, height: 630, alt: 'Palova, le logiciel des clubs de padel et de tennis' }],
    },
    twitter: { card: 'summary_large_image', images: [OG_IMAGE] },
  };
}

/** Page par besoin. Comme la vitrine, elle ne parle qu'à un prospect : un hôte club la renvoie chez lui. */
export default async function SujetPage({ params }: Props) {
  const slug = (await headers()).get('x-club-slug');
  if (slug) redirect('/');
  const topic = topicBySlug((await params).sujet);
  if (!topic) notFound();
  return <TopicPage topic={topic} />;
}
