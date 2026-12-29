/**
 * Racines servies par la plateforme (ex. prod "palova.fr,palova.app", préprod
 * "preprod.palova.fr"). La 1re est la racine CANONIQUE. Repli rétro-compat sur l'ancienne
 * variable singulière, puis `localhost` (dev).
 *
 * Miroir de `frontend/lib/access/roots.ts` : CORS, garde anti-requêtes forcées et cookies de
 * session doivent tous répondre à la même question « cet hôte est-il chez nous ? ».
 * Lu À CHAQUE APPEL (pas figé à l'import) : les tests changent l'environnement en cours de route.
 */
export function rootDomains(): string[] {
  const list = (process.env.FRONTEND_ROOT_DOMAINS || '')
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  return list.length ? list : [(process.env.FRONTEND_ROOT_DOMAIN || 'localhost').toLowerCase()];
}

/** Racine qui couvre l'hôte (apex ou sous-domaine, port ignoré), sinon null. */
export function rootForHost(host: string): string | null {
  const h = host.split(':')[0].toLowerCase();
  for (const root of rootDomains()) {
    if (h === root || h.endsWith(`.${root}`)) return root;
  }
  return null;
}

/**
 * Nom d'un cookie de session propre à l'environnement — miroir EXACT de
 * `scopedCookieName` (`frontend/lib/access/roots.ts`, gardé par un test qui lit ce fichier).
 * La préprod est un sous-domaine de la prod et reçoit aussi ses cookies : ses noms sont
 * suffixés (`pv_session_preprod`), la prod et le dev gardent le nom nu.
 */
export function scopedCookieName(base: string, root: string = rootDomains()[0]): string {
  const labels = root.split('.');
  if (labels.length < 3) return base;
  const suffix = labels[0].normalize('NFD').replace(/[^a-zA-Z0-9]/g, '');
  return suffix ? `${base}_${suffix}` : base;
}
