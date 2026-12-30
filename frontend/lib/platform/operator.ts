import { CANONICAL_ROOT } from '../access/roots';

// Qui exploite CETTE installation : nous (palova.fr), ou un club / un prestataire qui a installé
// Palova sur son propre serveur (docs/INSTALLER.md) ?
//
// ⚠️ Déduit du DOMAINE, jamais d'un réglage de plus à ne pas oublier : une installation tierce ne
// doit afficher ni nos mentions légales, ni nos tarifs, ni notre adresse. `localhost`
// (développement, tests) se comporte comme palova.fr.
//
// Miroir de `backend/src/utils/operator.ts`, gardé par un test qui lit ce fichier.
const PALOVA_ROOTS = ['palova.fr', 'palova.app', 'localhost', 'palova.test', 'palova2.test'];

export function isPalovaRoot(root: string): boolean {
  return PALOVA_ROOTS.some((r) => root === r || (r !== 'localhost' && root.endsWith(`.${r}`)));
}

export const SELF_HOSTED = !isPalovaRoot(CANONICAL_ROOT);

/** Domaine affiché dans les textes (« monclub.palova.fr »). */
export const SITE_DOMAIN = SELF_HOSTED ? CANONICAL_ROOT : 'palova.fr';

/** Où un club et ses tournois sont référencés. Ailleurs que chez nous, il n'y a que les clubs de
 *  CETTE installation : ni « annuaire Palova », ni calendrier « national ». */
export const DIRECTORY_NAME = SELF_HOSTED ? 'l’annuaire de ce site' : 'l’annuaire Palova';
export const TOURNAMENT_CALENDAR = SELF_HOSTED ? 'le calendrier des tournois' : 'le calendrier national';

/** Adresse de contact affichée aux visiteurs et aux gérants. */
export const CONTACT_EMAIL = SELF_HOSTED
  ? (process.env.NEXT_PUBLIC_OPERATOR_CONTACT_EMAIL || '').trim() || `contact@${CANONICAL_ROOT}`
  : 'contact@palova.fr';

/** Nom de l'exploitant (pied de page, page légale pas encore fournie). */
export const OPERATOR_NAME = SELF_HOSTED
  ? (process.env.NEXT_PUBLIC_OPERATOR_NAME || '').trim() || CANONICAL_ROOT
  : 'Palova';

/**
 * Adresse du code source, affichée dans le pied de page (AGPL-3.0, article 13 : les utilisateurs
 * d'une version en ligne doivent pouvoir obtenir SON code, modifications comprises).
 * Une installation tierce l'affiche toujours : le dépôt d'origine par défaut, le sien s'il a
 * modifié le code. Sur palova.fr, seulement si le réglage est posé.
 */
export const SOURCE_CODE_URL = (process.env.NEXT_PUBLIC_SOURCE_CODE_URL || '').trim()
  || (SELF_HOSTED ? 'https://github.com/palova-app/palova' : '');

/** Pages qui vendent NOTRE offre (tarifs, présentation, démo) : sans objet ailleurs. */
const PALOVA_OFFER_PAGES = ['/pour-les-clubs', '/tarifs', '/archive'];
/** Celles-ci portent le contenu du CLUB sur un hôte club ; sur la plateforme, le nôtre. */
const PLATFORM_OFFER_PAGES = ['/offres', '/faq'];

/** Cette page est-elle à renvoyer vers l'accueil, parce qu'elle parle de l'offre de Palova ? */
export function isPalovaOfferPage(slug: string | null, pathname: string, selfHosted = SELF_HOSTED): boolean {
  if (!selfHosted) return false;
  const pages = slug ? PALOVA_OFFER_PAGES : [...PALOVA_OFFER_PAGES, ...PLATFORM_OFFER_PAGES];
  return pages.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
