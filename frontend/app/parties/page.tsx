import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { api } from '@/lib/api';
import { canonicalFor, clubOgImage, clubTitle } from '@/lib/seo/seo';
import { PartiesClient } from './PartiesClient';

export async function generateMetadata(): Promise<Metadata> {
  const slug = (await headers()).get('x-club-slug');
  if (!slug) return { title: clubTitle('Parties ouvertes', 'Palova') };
  try {
    const club = await api.getClub(slug);
    const title = clubTitle('Parties ouvertes', club.name);
    const description = `Rejoignez une partie de padel au ${club.name} — places libres et niveaux affichés en direct.`;
    const image = clubOgImage(slug);
    return {
      title, description,
      alternates: { canonical: canonicalFor(slug, '/parties') },
      openGraph: { title, description, images: [{ url: image, width: 1200, height: 630 }] },
      twitter: { card: 'summary_large_image', title, description, images: [image] },
    };
  } catch {
    return { title: clubTitle('Parties ouvertes', 'Palova') };
  }
}

export default function PartiesPage() {
  return <PartiesClient />;
}
