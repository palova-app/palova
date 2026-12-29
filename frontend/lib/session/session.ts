import { CLUB_ID_COOKIE, rootForHost } from '../access/roots';
import { loginRedirectQuery } from './authGate';
import { platformUrl } from '../access/clubUrl';

const MAX_AGE = 60 * 60 * 24 * 7; // 7 jours, aligné sur l'expiry JWT

// Domaine du cookie calculé à l'écriture selon l'hôte courant : la session est posée
// sur la racine du domaine visité (`.palova.fr` OU `.palova.app`) → login indépendant
// par domaine. localhost / hôte inconnu → pas d'attribut `domain` (cookie hôte-only).
function cookieDomainAttr(): string {
  if (typeof window === 'undefined') return '';
  const root = rootForHost(window.location.host);
  return root && root !== 'localhost' ? `; domain=.${root}` : '';
}

// `Secure` seulement en HTTPS (prod) : sur localhost HTTP, un cookie Secure ne serait
// tout simplement pas posé par le navigateur.
function secureAttr(): string {
  return typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
}

export function writeCookie(name: string, value: string, maxAge: number) {
  document.cookie = `${name}=${encodeURIComponent(value)}${cookieDomainAttr()}; path=/; SameSite=Lax${secureAttr()}; max-age=${maxAge}`;
}

export function getCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

/** Évènement émis à chaque écriture de session : `useAuth` ne lit le cookie qu'au montage,
 *  donc sans ce signal un jeton renouvelé en cours de navigation (changement de mot de passe)
 *  resterait invisible des composants déjà montés, qui continueraient d'envoyer l'ancien. */
export const SESSION_EVENT = 'palova:session';

function announceSessionChange() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(SESSION_EVENT));
}

/**
 * Club géré courant (`clubId`, non secret). Le JETON, lui, n'est plus jamais écrit ici : le
 * serveur le pose en cookie HttpOnly à la connexion (`issueSession`, backend — spec
 * 2026-09-30). Annonce le changement pour que `useAuth` relise le témoin sans recharger.
 */
export function setClubContext(clubId?: string | null) {
  if (clubId) writeCookie(CLUB_ID_COOKIE, clubId, MAX_AGE);
  else writeCookie(CLUB_ID_COOKIE, '', 0);
  announceSessionChange();
}

/** Déconnexion côté serveur : seul lui peut effacer un cookie HttpOnly (il efface aussi
 *  `clubId` et l'ancien `token`). Ne lève jamais — se déconnecter doit toujours aboutir. */
export async function serverLogout(): Promise<void> {
  try { await fetch('/api/auth/logout', { method: 'POST' }); } catch { /* best-effort */ }
  announceSessionChange();
}

/**
 * Le jeton est MORT côté serveur (mot de passe changé → `tokenVersion` incrémenté, compte
 * supprimé) : on vide la session et on renvoie vers /login en gardant la page demandée.
 *
 * Appelé par `request()` (`lib/api.ts`) sur tout 401 reçu en réponse à un appel AUTHENTIFIÉ.
 * Avant le 2026-08-05, le message du serveur (« Token invalide ») remontait tel quel dans un
 * bandeau : le cookie restait, l'utilisateur restait « connecté » sur une application qui
 * échouait à chaque page, sans autre sortie que de trouver lui-même le bouton de déconnexion.
 *
 * ⚠️ Le geste vit ICI, pas dans `api.ts`, pour être moquable : jsdom interdit aussi bien
 * `Object.defineProperty(window, 'location')` que `jest.spyOn(window.location, 'assign')`
 * (propriété en lecture seule), et l'échec de la première forme est SILENCIEUX — on croit
 * avoir remplacé l'objet alors que la navigation ne se produit jamais.
 */
export function expireSession(reason?: string): void {
  // `request()` sert aussi côté serveur (`generateMetadata` des pages partagées) : ni cookie
  // ni navigation là-bas. Et jamais depuis /login, sinon un jeton mort y boucle.
  if (typeof window === 'undefined') return;
  if (window.location.pathname.startsWith('/login')) return;
  // Les ponts de session (dev, fin d'emprunt) gèrent eux-mêmes la session : un 401 lancé par
  // un autre composant monté sur ces pages ne doit pas les court-circuiter.
  if (window.location.pathname.startsWith('/session-bridge')) return;
  // Emprunt d'identité clos (« Quitter », ou clos depuis un autre onglet) : ce n'est PAS une
  // session morte. Se déconnecter effacerait aussi la session super-admin gardée côté serveur
  // (`pv_restore`) — c'est la page de restauration qui doit la reprendre (constaté en recette
  // le 2026-09-30 : les autres appels de la page, refusés à l'instant du « Quitter »,
  // déconnectaient tout avant que la restauration n'ait lieu).
  if (reason === 'IMPERSONATION_ENDED') {
    window.location.assign(platformUrl('/session-bridge/restore'));
    return;
  }
  const target = `/login${loginRedirectQuery(window.location.pathname, window.location.search)}`;
  void serverLogout().finally(() => window.location.assign(target));
}

/** true si le cookie de session est *host-only* sur cet hôte (donc NON partageable entre
 *  sous-domaines) — cas de `localhost` en dev : Chrome refuse tout cookie `*.localhost`.
 *  Miroir exact de `cookieDomainAttr` (host-only ⇔ pas d'attribut `domain`). Sert au
 *  « pont de session » de postAuth pour contourner le hop plateforme→club en dev. */
export function sessionCookieIsHostOnly(host: string): boolean {
  const root = rootForHost(host);
  return !root || root === 'localhost';
}
