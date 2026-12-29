import type { MetadataRoute } from 'next';
import { isDemoClub } from '../access/demoClub';

// Chemins de repli dupliqué entre clubs (gabarit Palova générique quand le club n'a rien
// personnalisé — cf. spec) : jamais indexés côté club, la copie plateforme reste canonique.
const FALLBACK_TEMPLATE_PATHS = ['/cgu', '/cgv', '/mentions-legales', '/confidentialite', '/offres', '/aide', '/faq', '/pour-les-clubs'];

function clubRules(): NonNullable<MetadataRoute.Robots['rules']> {
  return [{
    userAgent: '*',
    allow: ['/', '/club', '/events', '/events/*', '/tournois/*', '/parties', '/register', '/clubs/new'],
    disallow: [
      '/reserver', '/cours', '/me', '/joueurs', '/admin', '/superadmin', '/login', '/forgot-password',
      '/session-bridge', '/clubs',
      ...FALLBACK_TEMPLATE_PATHS,
    ],
  }];
}

function platformRules(): NonNullable<MetadataRoute.Robots['rules']> {
  return [{
    userAgent: '*',
    // `/decouvrir` a fusionné dans l'accueil `/` (il n'y redirige plus que par compatibilité) ;
    // `/archive` = copies figées des accueils d'avant la fusion, à ne jamais indexer.
    // `/contact` est indexable sur la PLATEFORME seulement : c'est une porte d'acquisition B2B,
    // elle n'a rien à faire dans l'index d'un sous-domaine club.
    allow: ['/', '/pour-les-clubs', '/tarifs', '/offres', '/faq', '/cgu', '/cgv', '/mentions-legales', '/confidentialite', '/register', '/clubs/new', '/contact'],
    disallow: ['/login', '/forgot-password', '/clubs', '/me', '/joueurs', '/admin', '/superadmin', '/session-bridge', '/tournois', '/decouvrir', '/aide', '/archive'],
  }];
}

/** Règles robots.txt pour l'hôte donné — pur, testable sans mocker next/headers.
 *
 *  Deux drapeaux, club uniquement (ignorés côté plateforme), et deux raisons différentes de
 *  désindexer TOTALEMENT un club :
 *  - `legalReady` = socle légal complet (cf. legalSocle.ts). Incomplet, l'annuaire ne le liste
 *    pas non plus (cf. club.service.ts) : il n'y a rien à indexer.
 *  - `published`  = le club a publié son site. Non publié, l'extérieur ne voit qu'une page
 *    « ouverture prochaine » : indexer ce club reviendrait à référencer une porte close.
 *
 *  Défauts `true` : ne casse pas les appelants qui n'ont pas encore ces informations, et un
 *  échec de fetch côté `app/robots.ts` ne doit jamais désindexer sur une panne transitoire. */
export function buildRobots(
  slug: string | null,
  host: string,
  legalReady: boolean = true,
  published: boolean = true,
): MetadataRoute.Robots {
  // Une démo n'a que de faux tournois et de faux joueurs, renouvelés chaque nuit : rien à indexer.
  if (slug && (!legalReady || !published || isDemoClub(slug))) {
    return { rules: [{ userAgent: '*', disallow: ['/'] }], sitemap: `https://${host}/sitemap.xml` };
  }
  return {
    rules: slug ? clubRules() : platformRules(),
    sitemap: `https://${host}/sitemap.xml`,
  };
}
