/**
 * Où atterrir après la connexion automatique du bandeau de démonstration.
 *
 * ⚠️ Recharger la page en place est le bon geste PARTOUT SAUF sur les pages
 * d'authentification : aucune d'elles ne redirige un visiteur DÉJÀ connecté (`app/login/page.tsx`
 * n'a pas de garde-fou de ce genre, et `proxy.ts` ne renvoie vers `/login` que faute de cookie).
 * Sur `/login`, un `reload()` réaffichait donc le formulaire « Bon retour. » à l'identique : la
 * session était bel et bien ouverte, mais la démonstration paraissait refuser la connexion —
 * exactement le geste qu'un prospect fait après s'être déconnecté. Constaté sur demo.palova.fr
 * le 2026-08-16.
 *
 * ⚠️ On atterrit sur `/` (le Club-house), sans chercher à honorer un `?next=` : le bandeau
 * promet « voyez la démonstration en joueur », pas de reprendre un parcours interrompu, et
 * l'accueil du club est la seule destination qui a du sens dans tous les cas.
 *
 * ⚠️ Le geste de navigation vit ICI, séparé du composant, pour être moquable : jsdom interdit
 * `jest.spyOn(window.location, 'assign')` (propriété en lecture seule) — même piège que
 * `expireSession()` (`lib/session/session.ts`) et `goToInviteCode()` (`lib/access/inviteNavigate.ts`), même
 * remède.
 */
const AUTH_PATHS = ['/login', '/register', '/forgot-password', '/reset-password', '/session-bridge'];

/** true si la page ne sait pas quoi faire d'un visiteur qui vient de se connecter. */
export function isAuthPath(pathname: string): boolean {
  // Ancré au SEGMENT (`/reset-password/<jeton>` compte, `/loginateur` non).
  return AUTH_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export function afterDemoLogin(): void {
  if (isAuthPath(window.location.pathname)) {
    window.location.assign('/');
    return;
  }
  // On est déjà sur la bonne page du bon hôte : c'est toute la page qui doit se relire avec une
  // session (les rails, la cloche, l'agenda).
  window.location.reload();
}

/** Visite côté gérant : on ouvre le back-office, c'est ce que le bouton promet. */
export function openDemoManager(): void {
  window.location.assign('/admin');
}

/** Retour côté joueur depuis le back-office, que ce compte ne peut pas ouvrir. */
export function openDemoHome(): void {
  window.location.assign('/');
}
