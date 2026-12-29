import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { api } from '@/lib/api';
import { canonicalFor, clubOgImage, clubTitle } from '@/lib/seo/seo';
import { ReserverClient } from './ReserverClient';

// ⚠️ La page la plus partagée d'un club n'avait AUCUNE métadonnée : onglet « Palova », et un
// lien envoyé dans un groupe WhatsApp ne portait ni le nom du club ni sa carte de marque.
// Même motif que /club et /events — le slug vient de l'en-tête posé par le proxy.
export async function generateMetadata(): Promise<Metadata> {
  const slug = (await headers()).get('x-club-slug');
  if (!slug) return { title: clubTitle('Réserver', 'Palova') };
  try {
    const club = await api.getClub(slug);
    const title = clubTitle('Réserver', club.name);
    const description = `Réservez un terrain au ${club.name}${club.city ? `, à ${club.city}` : ''} — disponibilités en temps réel.`;
    const image = clubOgImage(slug);
    return {
      title, description,
      alternates: { canonical: canonicalFor(slug, '/reserver') },
      openGraph: { title, description, images: [{ url: image, width: 1200, height: 630 }] },
      twitter: { card: 'summary_large_image', title, description, images: [image] },
    };
  } catch {
    return { title: clubTitle('Réserver', 'Palova') };
  }
}

export default function ReserverPage() {
  return <ReserverClient />;
}
