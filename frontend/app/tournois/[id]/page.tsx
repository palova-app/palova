import type { Metadata } from 'next';
import { api, API_BASE_URL } from '@/lib/api';
import { canonicalFor, clubTitle } from '@/lib/seo/seo';
import { GENDER_LABEL } from '@/lib/events/events';
import { formatDateShortTimeRange, heroPlacesLabel } from '@/lib/tournament/tournament';
import { TournamentDetailClient } from './TournamentDetailClient';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  try {
    const t = await api.getTournament(id);
    const title = clubTitle(t.name, t.club.name);
    const dateLabel = formatDateShortTimeRange(t.startTime, t.endTime, t.club.timezone);
    const places = heroPlacesLabel(t.confirmedCount, t.maxTeams);
    const description = [`${t.category} · ${GENDER_LABEL[t.gender]}`, dateLabel, places?.text, t.club.name].filter(Boolean).join(' · ');
    // Carte OG dynamique 1200×630 (état réel du tournoi), versionnée par ?v=<cardVersion>
    // pour que les crawlers (qui cachent par URL) re-crawlent à chaque nouvel état. Avant,
    // c'était la couverture du club — donc la même vignette pour ses 40 tournois.
    const image = `${API_BASE_URL}/api/clubs/${t.club.slug}/tournaments/${id}/card.png${t.cardVersion ? `?v=${t.cardVersion}` : ''}`;
    return {
      title, description,
      alternates: { canonical: canonicalFor(t.club.slug, `/tournois/${id}`) },
      openGraph: { title, description, images: [{ url: image, width: 1200, height: 630 }] },
      twitter: { card: 'summary_large_image', title, description, images: [image] },
    };
  } catch {
    return { title: 'Tournoi · Palova' };
  }
}

export default async function TournamentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TournamentDetailClient id={id} />;
}
