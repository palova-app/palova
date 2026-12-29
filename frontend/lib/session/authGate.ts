// Chemins accessibles sans être connecté (portes d'entrée de l'app + pages de
// contenu public : légales, FAQ, offres/tarifs, grille des niveaux — lisibles par tout
// visiteur).
// `/niveaux` = les 8 paliers de padel : du contenu, pas une donnée de club, et la page qu'on
// envoie à quelqu'un qui demande « ça veut dire quoi, 4,3 ? » — donc sans compte.
// `/archive` = copies figées des accueils d'avant la fusion (jamais indexées, hors
// navigation) : l'archive de l'accueil VISITEUR doit s'ouvrir sans session, sinon elle
// ne montrerait jamais ce qu'elle est censée montrer.
// ⚠️ `/api/vitrine/demo` : la route Next de « Voir la démo » (POST, sans session) — sans elle,
// un visiteur anonyme de la vitrine se voit renvoyé vers /login avant même d'atteindre la
// route, qui n'a alors plus aucune chance de s'exécuter (constaté le 2026-09-23, vérifié en
// conditions réelles avec le verrou posé).
export const PUBLIC_PATHS = [
  '/login', '/register', '/clubs/new', '/forgot-password',
  '/parties', '/club', '/session-bridge', '/contact',
  '/faq', '/cgu', '/cgv', '/mentions-legales', '/confidentialite', '/offres', '/tarifs',
  '/aide', '/archive', '/niveaux', '/pour-les-clubs', '/api/vitrine/demo',
];

/** true si le chemin est public (exact ou sous-chemin d'un PUBLIC_PATHS). */
export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'));
}

/** Query string à accoler à `/login` pour revenir à la page demandée après connexion
 *  (`?next=<chemin encodé>`) — posée par le proxy quand il verrouille un chemin privé, pour
 *  qu'un lien de mail (ex. `/me/matches`) ouvert sans session ne se perde pas au login.
 *  Le chemin est same-origin par construction (pathname+search de la requête) et `safeNext`
 *  (postAuth) le revalide côté client (anti open-redirect). Vide pour la racine `/` (rien
 *  d'utile à restaurer — et la racine ne déclenche de toute façon jamais ce verrou). */
export function loginRedirectQuery(pathname: string, search = ''): string {
  if (pathname === '/') return '';
  return `?next=${encodeURIComponent(pathname + search)}`;
}

/** true si le chemin est accessible sans login sur l'HÔTE PLATEFORME (la racine `/` = vitrine
 * marketing, en plus des pages publiques communes). N'affecte PAS les sous-domaines club. */
export function isPlatformPublicPath(pathname: string): boolean {
  // `/` = vitrine, `/tournois` = calendrier national public (la fiche /tournois/[id] vit sur l'hôte club).
  // `/decouvrir` = la page vit réellement ici, sur l'hôte plateforme.
  return pathname === '/' || pathname === '/tournois' || pathname === '/decouvrir' || isPublicPath(pathname);
}

/** true si le chemin est accessible sans login sur un HÔTE CLUB : la racine `/` est le
 * Club-house — la VITRINE du club (parties ouvertes, offres, présentation) — visible de
 * tout visiteur, comme /parties et /club ; les blocs personnels s'y masquent sans session. */
export function isClubPublicPath(pathname: string): boolean {
  // La racine = Club-house (vitrine publique). Les fiches tournoi/event/terrain et leurs
  // listes sont liées depuis cette vitrine et conçues pour l'anonyme (CTA « Se connecter
  // pour s'inscrire ») : sans ça, un visiteur qui clique un event « à la une » ou un terrain
  // de la galerie tombait sur /login (cul-de-sac). `/decouvrir` n'a rien à faire sur un hôte
  // club — la page se renvoie elle-même vers la plateforme dès son montage — mais cette
  // redirection doit pouvoir s'exécuter sans passer par /login d'abord, donc elle doit rester
  // publique ici aussi.
  // ⚠️ `/reserver` est public depuis le 2026-08-10 : la grille est la VITRINE du club — voir
  // les créneaux et les prix ne demande pas de compte, RÉSERVER si. `ClubReserve` est déjà écrit
  // pour l'anonyme (chaque appel personnel gardé par `if (!token)`, taper un créneau renvoie
  // vers /login) ; c'était le proxy, et lui seul, qui envoyait le visiteur sur « Connectez-vous »
  // — y compris sur la démonstration envoyée aux clubs, où le mail promet « rien à créer ».
  // Le verrou réel est côté serveur : `/availability` est public, `holdSlot` exige un token.
  // ⚠️ `/classement` est public depuis le 2026-08-11, pour la MÊME raison que `/reserver` la
  // veille : c'est une des pages qu'on montre à un club démarché, et le mail de prospection
  // promet « rien à créer ». Ce qui protège les joueurs n'est pas ce verrou-ci — c'est l'opt-in
  // `showInLeaderboard` (faux par défaut), le `noindex` de la page, et le fait qu'on n'y publie
  // que nom + niveau, ce que `/parties` montre déjà de tout joueur d'une partie ouverte.
  return pathname === '/'
    || pathname === '/reserver'
    || pathname === '/classement'
    || pathname === '/tournois' || pathname.startsWith('/tournois/')
    || pathname === '/events' || pathname.startsWith('/events/')
    || pathname === '/terrains' || pathname.startsWith('/terrains/')
    || pathname === '/decouvrir'
    || isPublicPath(pathname);
}
