// Portée du verrou d'accès privé (Basic Auth de `proxy.ts`). Fonctions pures : le proxy n'est
// pas testable directement (NextRequest/NextResponse), la décision l'est — même découpage que
// `robotsRules.ts` / `app/robots.ts`.
//
// ⚠️ Le verrou n'est pas une frontière de sécurité : il ne couvre que le frontend. L'API
// (`api.palova.fr`) répond sans lui — c'est ce qui permet aux cartes OG de s'afficher site
// fermé. Il arrête un visiteur et un robot d'indexation, pas quelqu'un qui interroge l'API.

/** `SITE_LOCK_SLUGS` → liste de slugs normalisée. Séparateur virgule, casse et espaces libres. */
export function parseLockSlugs(raw: string | undefined): string[] {
  return (raw || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
}

/**
 * Le verrou s'applique-t-il à cet hôte ? (les identifiants sont testés à part par l'appelant)
 *
 * - liste VIDE → tout le site, hôte plateforme compris. C'est le comportement historique, et
 *   le défaut : un `.env.prod` qui ignore `SITE_LOCK_SLUGS` reste entièrement privé.
 * - liste POSÉE → seuls ces clubs restent derrière le mot de passe ; la plateforme et tous les
 *   autres clubs sont publics. Le cas d'usage : ouvrir au club pilote sans exposer la démo.
 * - entrée terminée par `*` → PRÉFIXE (`demo-*` verrouille `demo-padel-du-lac`). C'est ce qui
 *   permet de fermer chaque démonstration préparée pour un club prospect sans toucher à la
 *   variable d'environnement ni redémarrer le frontend à chaque nouveau club.
 *
 * Un hôte inconnu est vu comme la plateforme par `clubSlugFromHost` (slug `null`) : il suit
 * donc le sort de la plateforme, jamais celui d'un club listé.
 */
export function lockApplies(slug: string | null, lockSlugs: string[]): boolean {
  if (lockSlugs.length === 0) return true;
  if (slug === null) return false;
  const s = slug.toLowerCase();
  return lockSlugs.some((entry) => {
    if (!entry.endsWith('*')) return entry === s;
    // ⚠️ Le préfixe doit être suivi d'au moins un caractère : `demo-*` couvre `demo-abc`,
    // jamais `demo-` tout court, qui serait un slug distinct qu'on n'a pas voulu viser.
    const prefix = entry.slice(0, -1);
    return s.length > prefix.length && s.startsWith(prefix);
  });
}

/**
 * Le club est-il ouvert à tous alors que le reste du site est fermé ? (`SITE_OPEN_SLUGS`)
 *
 * Le cas d'usage : la démo générale se visite librement, `palova.fr` reste sur invitation.
 * ⚠️ Slug EXACT, jamais un préfixe : `demo` ne doit pas pouvoir ouvrir `demo-<club>`, qui
 * porte le nom d'un vrai club démarché. ⚠️ La plateforme (slug `null`) n'est jamais ouverte ici.
 * ⚠️ `/cgu` reste fermée : c'est la page légale de Palova servie sur l'hôte du club. `/register`
 * la suit — on n'inscrit pas quelqu'un sans qu'il puisse lire les conditions ; la démo se visite
 * avec ses comptes fictifs.
 */
const CLOSED_ON_OPEN_CLUB = ['/cgu', '/register'];

export function openedBySlug(slug: string | null, openSlugs: string[], pathname: string): boolean {
  if (slug === null || !openSlugs.includes(slug.toLowerCase())) return false;
  return !CLOSED_ON_OPEN_CLUB.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** La plateforme (`palova.fr`) est-elle sur invitation ? Même calcul que `proxy.ts`. */
export function platformClosed(env: Record<string, string | undefined>): boolean {
  return !!(env.SITE_USER && env.SITE_PASS) && lockApplies(null, parseLockSlugs(env.SITE_LOCK_SLUGS));
}
