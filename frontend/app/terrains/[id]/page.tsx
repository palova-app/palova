import type { Metadata } from 'next';
import { api, API_BASE_URL } from '@/lib/api';
import { CourtDetailClient } from './CourtDetailClient';

// Métadonnées Open Graph : resourceId est globalement unique (cuid), pas besoin du slug du
// club pour résoudre la ressource — fetch anonyme direct (contrairement à /parties/[id] qui
// a besoin de x-club-slug). Tout échec → repli neutre, jamais de page 500 pour un aperçu.
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  try {
    const resource = await api.getResource(id);
    const title = `${resource.name} · ${resource.club.name}`;
    const description = resource.description?.trim().slice(0, 155)
      || `${resource.name} chez ${resource.club.name} — réservez en ligne.`;
    const image = resource.photoUrl
      ? `${API_BASE_URL}${resource.photoUrl}`
      : `${API_BASE_URL}/api/clubs/${resource.club.slug}/icon/og.png`;
    return {
      title, description,
      openGraph: { title, description, images: [{ url: image, width: 1200, height: 630 }] },
      twitter: { card: 'summary_large_image', title, description, images: [image] },
    };
  } catch {
    return { title: 'Palova' };
  }
}

export default async function CourtDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CourtDetailClient resourceId={id} />;
}
