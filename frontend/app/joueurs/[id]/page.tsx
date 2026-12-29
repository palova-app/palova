import type { Metadata } from 'next';
import { PlayerProfileClient } from '@/components/player/PlayerProfileClient';

export async function generateMetadata(): Promise<Metadata> {
  return { title: 'Profil joueur · Palova', robots: { index: false, follow: false } };
}

export default async function PlayerProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PlayerProfileClient userId={id} />;
}
