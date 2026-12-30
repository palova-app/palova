import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { platformTitle } from '@/lib/seo/seo';
import { CANONICAL_ROOT } from '@/lib/access/roots';
import { TWO_WAYS_PAGE, TWO_WAYS_PATH } from '@/lib/club/twoWays';
import { TwoWaysPage } from '@/components/platform/landing/TwoWaysPage';

// ⚠️ Adresses ABSOLUES, comme la vitrine : l'app ne pose pas de `metadataBase`.
const PAGE_URL = `https://${CANONICAL_ROOT}${TWO_WAYS_PATH}`;
const OG_IMAGE = `https://${CANONICAL_ROOT}/vitrine/og.jpg`;

export const metadata: Metadata = {
  title: platformTitle(TWO_WAYS_PAGE.seoTitle),
  description: TWO_WAYS_PAGE.description,
  alternates: { canonical: PAGE_URL },
  openGraph: {
    title: 'Palova : avec nous, ou chez vous',
    description: TWO_WAYS_PAGE.description,
    url: PAGE_URL,
    type: 'website',
    images: [{ url: OG_IMAGE, width: 1200, height: 630, alt: 'Palova, le logiciel des clubs de padel et de tennis' }],
  },
  twitter: { card: 'summary_large_image', images: [OG_IMAGE] },
};

/** Comme la vitrine, cette page ne parle qu'à un prospect : un hôte club la renvoie chez lui. */
export default async function DeuxFaconsPage() {
  const slug = (await headers()).get('x-club-slug');
  if (slug) redirect('/');
  return <TwoWaysPage />;
}
