import type { Metadata } from 'next';
import { api, API_BASE_URL } from '@/lib/api';
import { canonicalFor, clubTitle } from '@/lib/seo/seo';
import { KIND_LABEL } from '@/lib/events/events';
import { formatDateShortTimeRange, heroPlacesLabel } from '@/lib/tournament/tournament';
import { EventDetailClient } from './EventDetailClient';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  try {
    const event = await api.getEvent(id);
    const title = clubTitle(event.name, event.club.name);
    const dateLabel = formatDateShortTimeRange(event.startTime, event.endTime, event.club.timezone);
    const places = heroPlacesLabel(event.confirmedCount, event.capacity);
    const description = [KIND_LABEL[event.kind], dateLabel, places?.text, event.club.name].filter(Boolean).join(' · ');
    // Carte OG dynamique 1200×630 (état réel de l'event), versionnée par ?v=<cardVersion>
    // pour que les crawlers (qui cachent par URL) re-crawlent à chaque nouvel état. Avant,
    // c'était l'image du club — donc la même vignette pour tous ses events.
    const image = `${API_BASE_URL}/api/clubs/${event.club.slug}/events/${id}/card.png${event.cardVersion ? `?v=${event.cardVersion}` : ''}`;
    return {
      title, description,
      alternates: { canonical: canonicalFor(event.club.slug, `/events/${id}`) },
      openGraph: { title, description, images: [{ url: image, width: 1200, height: 630 }] },
      twitter: { card: 'summary_large_image', title, description, images: [image] },
    };
  } catch {
    return { title: 'Event · Palova' };
  }
}

export default async function EventDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EventDetailClient id={id} />;
}
