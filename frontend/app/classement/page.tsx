import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { api } from '@/lib/api';
import { clubTitle } from '@/lib/seo/seo';
import { ClassementClient } from './ClassementClient';

// ⚠️ **Jamais indexé** (contrairement à /parties, qui l'est) : cette page nomme des membres du
// club et donne leur niveau. C'est un contenu d'adhérents — le classement exige d'ailleurs un
// jeton côté serveur — pas une vitrine. Même règle que la fiche d'un joueur.
// ⚠️ Le titre porte le nom du CLUB, comme /reserver et /events : « Classement du club · Palova »
// s'affichait dans l'onglet d'un joueur qui a déjà trois clubs ouverts, sans dire lequel.
// Pas d'`openGraph` ici, volontairement : la page n'est pas faite pour être partagée.
export async function generateMetadata(): Promise<Metadata> {
  const robots = { index: false, follow: false };
  const slug = (await headers()).get('x-club-slug');
  if (!slug) return { title: clubTitle('Classement', 'Palova'), robots };
  try {
    const club = await api.getClub(slug);
    return { title: clubTitle('Classement', club.name), robots };
  } catch {
    return { title: clubTitle('Classement', 'Palova'), robots };
  }
}

export default function ClassementPage() {
  return <ClassementClient />;
}
