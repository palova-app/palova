import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { platformTitle } from '@/lib/seo/seo';
import { CANONICAL_ROOT } from '@/lib/access/roots';
import { ClubLandingPage } from '@/components/platform/landing/ClubLandingPage';

// ⚠️ Adresses ABSOLUES : l'app ne pose pas de `metadataBase`, et une image d'aperçu relative
// n'est pas résolue par le robot LinkedIn.
const PAGE_URL = `https://${CANONICAL_ROOT}/pour-les-clubs`;
const OG_IMAGE = `https://${CANONICAL_ROOT}/vitrine/og.jpg`;

const DESCRIPTION =
  'Réservations, parties, tournois, cours, abonnements, caisse et site web : un seul logiciel gère ' +
  'tout votre club. 0 € par mois, sans engagement. Démo en ligne.';

export const metadata: Metadata = {
  title: platformTitle('Logiciel de gestion gratuit pour clubs de padel et tennis'),
  description: DESCRIPTION,
  alternates: { canonical: PAGE_URL },
  openGraph: {
    title: 'Palova : un seul logiciel pour gérer tout votre club',
    description: DESCRIPTION,
    url: PAGE_URL,
    type: 'website',
    images: [{ url: OG_IMAGE, width: 1200, height: 630, alt: 'Palova, le logiciel des clubs de padel et de tennis' }],
  },
  twitter: { card: 'summary_large_image', images: [OG_IMAGE] },
};

/**
 * La page vitrine (/pour-les-clubs) : toujours le contenu plateforme, ouverte à tous en prod
 * (cf. lib/access/openPaths.ts). Un club qui utilise déjà Palova n'a rien à y apprendre : sur un hôte
 * club, redirection serveur vers son propre site (307, comme /faq → /aide) — contrairement à
 * /tarifs (une grille de prix reste consultable pour un club déjà client), cette page ne
 * parle qu'à un prospect.
 */
export default async function PourLesClubsPage() {
  const slug = (await headers()).get('x-club-slug');
  if (slug) redirect('/');
  return <ClubLandingPage />;
}
