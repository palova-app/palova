import { AuthResponse } from '@/lib/api';
import { getCookie, setClubContext, sessionCookieIsHostOnly } from '@/lib/session/session';
import { clubUrl, platformUrl } from '@/lib/access/clubUrl';
import { hardNavigate, currentHost } from '@/lib/nav';
import { AUTH_HINT_COOKIE } from '../access/roots';

/** Minimum requis du routeur Next : on n'utilise que push(). */
type Pushable = { push: (href: string) => void };

/** Origine (schéma + hôte + port) d'une URL absolue produite par clubUrl/platformUrl. */
function originOf(absolute: string): string {
  return new URL(absolute).origin;
}

/**
 * Pont de session du DEV (spec 2026-09-30) : départ vers `/session-bridge/depart` de l'hôte
 * COURANT, qui demande au serveur un code à usage unique puis file vers l'hôte cible, où il
 * est échangé contre le cookie. Le jeton ne voyage JAMAIS dans une URL. En prod ce chemin ne
 * sert pas : le cookie couvre toute la racine.
 */
export function bridgeOutUrl(target: string, to: string, clubId?: string | null): string {
  const frag = new URLSearchParams({ target, to });
  if (clubId) frag.set('clubId', clubId);
  return `/session-bridge/depart#${frag.toString()}`;
}

/** Vrai quand le cookie de session ne suit pas d'un sous-domaine à l'autre (dev `*.localhost`). */
function needsBridge(): boolean {
  return sessionCookieIsHostOnly(currentHost());
}

/**
 * Navigation plateforme → sous-domaine d'un club. En dev (cookie host-only sur
 * `*.localhost`) le cookie de session ne suit pas le sous-domaine : on passe par le pont.
 * En prod (`.palova.fr`), le cookie couvre déjà `*.palova.fr` → navigation directe.
 *
 * ⚠️ **Tout** lien plateforme → club doit passer par ici. Un `hardNavigate(clubUrl(slug))`
 * nu débarque sur le sous-domaine avec le cookie qui y traînait — celui du compte
 * précédemment connecté, jamais nettoyé par un logout fait côté plateforme (host-only).
 * C'était la cause du bug « je me reconnecte en B et je me retrouve en A sur le club ».
 *
 * `signedIn` : le `token` de `useAuth` (le marqueur de session) ou n'importe quelle valeur
 * vraie ; null (visiteur non connecté) → rien à ponter, navigation directe. Le paramètre
 * garde son ancien type pour ne pas toucher les appelants (ménage à l'étape 3).
 */
export function goToClub(slug: string, signedIn: string | boolean | null, to = '/', clubId?: string | null): void {
  hardNavigate(
    signedIn && needsBridge()
      ? bridgeOutUrl(originOf(clubUrl(slug, '/')), to, clubId)
      : clubUrl(slug, to),
  );
}

/**
 * Même chose, mais sous forme d'URL — pour un `<a href>` vers un club. Intercepter ces liens
 * au clic (preventDefault + navigation JS) casserait le clic-milieu, le Ctrl+clic et les
 * `target="_blank"` : on produit donc directement le bon href, et l'ancre reste une ancre.
 *
 * La session est lue sur le témoin `pv_auth` (même source que `useAuth`) plutôt que passée
 * en prop : ces liens vivent dans une demi-douzaine de composants d'affichage (annuaire,
 * rails, agenda) qui n'ont aucune raison de connaître la session.
 *
 * En SSR on ne ponte jamais. En prod (cookie partagé sur `.palova.fr`) le résultat est
 * exactement l'URL club — le pont ne sert qu'au dev, où le cookie est host-only. Depuis le
 * 2026-09-30, le pont ne transporte plus aucun jeton : l'URL ne contient qu'une cible.
 *
 * ⚠️ **Uniquement pour une navigation du viewer lui-même.** Toute URL destinée à être
 * PARTAGÉE (copiée dans le presse-papier, mise dans un email, un QR code, une carte OG) doit
 * utiliser `clubUrl`.
 */
export function clubHref(slug: string, to = '/', clubId?: string | null): string {
  if (typeof window === 'undefined') return clubUrl(slug, to);
  const signedIn = getCookie(AUTH_HINT_COOKIE) === '1';
  return signedIn && needsBridge()
    ? bridgeOutUrl(originOf(clubUrl(slug, '/')), to, clubId)
    : clubUrl(slug, to);
}

/**
 * Miroir de `clubHref`, sens inverse : URL vers l'hôte PLATEFORME pour un `<a href>` (le
 * raccourci super-admin de la barre d'icônes). Même raison d'être — en dev le cookie est
 * host-only sur `*.localhost`, un href nu débarque sur palova.fr déconnecté.
 */
export function platformHref(to = '/'): string {
  if (typeof window === 'undefined') return platformUrl(to);
  const signedIn = getCookie(AUTH_HINT_COOKIE) === '1';
  return signedIn && needsBridge()
    ? bridgeOutUrl(originOf(platformUrl('/')), to)
    : platformUrl(to);
}

/** Cas particulier le plus fréquent : le back-office du club. */
export function goToClubAdmin(slug: string, signedIn: string | boolean | null, clubId?: string | null): void {
  goToClub(slug, signedIn, '/admin', clubId);
}

/**
 * Démarre un emprunt d'identité : le serveur a déjà posé la session empruntée et rangé la
 * session super-admin dans `pv_restore` (HttpOnly) en répondant à `/impersonate`. Il ne reste
 * qu'à aller sur le club (pont du dev si besoin, avec la session COURANTE, donc empruntée).
 */
export function startClubImpersonation(slug: string, to: string, clubId: string): void {
  setClubContext(clubId);
  goToClub(slug, true, to, clubId);
}

/**
 * Retour vers la plateforme (lien du menu profil). Miroir de `goToClub`, sens inverse : pont
 * de session en dev (cookie host-only), navigation directe en prod.
 */
export function goToPlatform(signedIn: string | boolean | null, to = '/'): void {
  hardNavigate(
    signedIn && needsBridge()
      ? bridgeOutUrl(originOf(platformUrl('/')), to)
      : platformUrl(to),
  );
}

/** N'autorise qu'un chemin interne (même origine) comme cible de redirection post-auth.
 *  Rejette les URL absolues, le protocol-relative (`//`) et la ruse backslash (`/\`) — anti open-redirect (CWE-601). */
export function safeNext(next?: string): string | undefined {
  return next && /^\/(?![/\\])/.test(next) ? next : undefined;
}

// Routage post-authentification (login réussi, code email validé, ou reset de mot de passe)
// selon le rôle et le contexte d'hôte (plateforme vs sous-domaine club).
// Extrait de /login pour être partagé avec /forgot-password.
export async function finishAuth(auth: AuthResponse, slug: string | null, router: Pushable, next?: string): Promise<void> {
  if (!slug && auth.user?.isSuperAdmin) {
    setClubContext(null);
    const wanted = safeNext(next);
    router.push(wanted && /^\/superadmin(\/|$)/.test(wanted) ? wanted : '/superadmin');
    return;
  }
  const memberships = auth.memberships;
  if (slug) {
    // ⚠️ PAS d'adhésion automatique ici : se connecter n'est pas un acte d'adhésion. Cette
    // ligne (api.joinClub) défaisait le geste « Quitter » de /me/profile?tab=clubs à la
    // connexion suivante — invisible pour un joueur mono-club, qui se connecte forcément sur
    // le site de son club. L'adhésion se recrée à la 1re réservation (assertMembershipAndWindow)
    // ou au 1er join de partie (ensureActiveMembership) ; l'INSCRIPTION garde la sienne
    // (app/register/page.tsx), créer son compte sur le site d'un club étant un acte d'adhésion.
    const m = memberships.find((x) => x.slug === slug);
    setClubContext(m?.clubId ?? null);
    router.push(m ? '/admin' : (safeNext(next) || '/')); // staff du club → back-office, sinon next (ou réservation)
  } else {
    const managed = memberships[0];
    setClubContext(managed?.clubId ?? null);
    if (managed) goToClubAdmin(managed.slug, auth.token, managed.clubId);
    else router.push('/'); // joueur (pas staff) → accueil plateforme personnalisé (« Vos clubs » + annuaire)
  }
}
