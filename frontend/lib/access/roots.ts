// Source de vérité des domaines racines de la plateforme (multi-domaines).
// Ex. prod : "palova.fr,palova.app" — la 1re entrée est la racine CANONIQUE
// (liens emails, repli SSR, canonical SEO). En dev : repli sur "localhost".
//
// NEXT_PUBLIC_ROOT_DOMAINS est inliné au build par Next ; repli rétro-compat sur
// l'ancienne variable singulière NEXT_PUBLIC_ROOT_DOMAIN.
export const ROOT_DOMAINS: string[] = (process.env.NEXT_PUBLIC_ROOT_DOMAINS || '')
  .split(',')
  .map((d) => d.trim().toLowerCase())
  .filter(Boolean);

if (ROOT_DOMAINS.length === 0) {
  ROOT_DOMAINS.push((process.env.NEXT_PUBLIC_ROOT_DOMAIN || 'localhost').toLowerCase());
}

/** Racine canonique (1re de la liste) : emails, repli SSR, canonical SEO. */
export const CANONICAL_ROOT = ROOT_DOMAINS[0];

/** Racine de la liste qui matche l'hôte donné (apex ou sous-domaine), sinon null. */
export function rootForHost(host: string): string | null {
  const h = host.split(':')[0].toLowerCase();
  for (const root of ROOT_DOMAINS) {
    if (h === root || h.endsWith(`.${root}`)) return root;
  }
  return null;
}

/**
 * Nom d'un cookie de session propre à l'environnement.
 *
 * ⚠️ Une racine qui est elle-même un SOUS-DOMAINE (la préprod, `preprod.palova.fr`) reçoit
 * AUSSI les cookies posés sur sa racine parente (`.palova.fr`, la prod) : le navigateur envoie
 * alors deux `token`, le plus ancien est lu, la préprod le refuse et efface le sien — et la
 * connexion à la préprod « échoue » pour quiconque s'est déjà connecté en prod (constaté le
 * 2026-09-27 : ça marchait en navigation privée, pas ailleurs). D'où un nom suffixé par la
 * 1re étiquette de la racine sur ces environnements. La prod (`palova.fr`, `palova.app`) et le
 * dev (`localhost`) gardent le nom nu : aucune session existante n'y est perdue.
 */
export function scopedCookieName(base: string, root: string = CANONICAL_ROOT): string {
  const labels = root.split('.');
  if (labels.length < 3) return base;
  const suffix = labels[0].normalize('NFD').replace(/[^a-zA-Z0-9]/g, '');
  return suffix ? `${base}_${suffix}` : base;
}

/** Noms des cookies de session de CET environnement (cf. `scopedCookieName`). */
export const TOKEN_COOKIE = scopedCookieName('token');
export const CLUB_ID_COOKIE = scopedCookieName('clubId');
/** Cookie HttpOnly du jeton — posé et effacé par le SERVEUR uniquement (spec 2026-09-30).
 *  Le site ne le lit qu'au rendu serveur (`proxy.ts`, `layout.tsx`), jamais dans le navigateur. */
export const SESSION_COOKIE = scopedCookieName('pv_session');
/** Témoin lisible « une session existe » : ne contient aucun secret. */
export const AUTH_HINT_COOKIE = scopedCookieName('pv_auth');
