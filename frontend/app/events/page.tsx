import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { api } from '@/lib/api';
import { canonicalFor, clubOgImage, clubTitle } from '@/lib/seo/seo';
import { EventsClient } from './EventsClient';

export async function generateMetadata(): Promise<Metadata> {
  const slug = (await headers()).get('x-club-slug');
  if (!slug) return { title: clubTitle('Activités', 'Palova') };
  try {
    const club = await api.getClub(slug);
    const title = clubTitle('Activités', club.name);
    const description = `Découvrez les tournois, animations et cours à venir au ${club.name}.`;
    const image = clubOgImage(slug);
    return {
      title, description,
      alternates: { canonical: canonicalFor(slug, '/events') },
      openGraph: { title, description, images: [{ url: image, width: 1200, height: 630 }] },
      twitter: { card: 'summary_large_image', title, description, images: [image] },
    };
  } catch {
    return { title: clubTitle('Activités', 'Palova') };
  }
}

export default function EventsPage() {
  return <EventsClient />;
}
