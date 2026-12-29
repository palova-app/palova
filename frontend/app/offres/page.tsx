import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { api } from '@/lib/api';
import { canonicalFor, clubOgImage, clubTitle, platformTitle } from '@/lib/seo/seo';
import { OffresClient } from './OffresClient';

export async function generateMetadata(): Promise<Metadata> {
  const slug = (await headers()).get('x-club-slug');
  if (!slug) return { title: platformTitle('Nos offres') };
  try {
    const club = await api.getClub(slug);
    const title = clubTitle('Nos offres', club.name);
    const description = `Abonnements, carnets et formules du ${club.name}.`;
    const image = clubOgImage(slug);
    return {
      title, description,
      alternates: { canonical: canonicalFor(slug, '/offres') },
      openGraph: { title, description, images: [{ url: image, width: 1200, height: 630 }] },
      twitter: { card: 'summary_large_image', title, description, images: [image] },
    };
  } catch {
    return { title: clubTitle('Nos offres', 'Palova') };
  }
}

export default function OffresPage() {
  return <OffresClient />;
}
