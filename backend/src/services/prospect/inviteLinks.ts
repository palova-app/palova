// Les deux liens d'un prospect. Domaine racine CANONIQUE (1re entrée de
// FRONTEND_ROOT_DOMAINS), même règle que `email/links.ts` : un lien d'email pointe toujours
// vers la canonique. Le sous-domaine `demo` est le club de démonstration.
const ROOT = ((process.env.FRONTEND_ROOT_DOMAINS || '')
  .split(',').map((d) => d.trim()).filter(Boolean)[0]
  || process.env.FRONTEND_ROOT_DOMAIN || 'localhost').toLowerCase();
const IS_LOCAL = ROOT === 'localhost' || ROOT.startsWith('localhost');

export interface InviteLinks { platformUrl: string; demoUrl: string }

/**
 * ⚠️ `demoSlug` — quand une démonstration a été préparée à l'enseigne de CE club, le lien
 * pointe dessus au lieu de la démo générique. C'est ce qui permet de préparer les meilleurs
 * prospects avant de lancer la campagne sans rien changer au reste : ceux qui n'en ont pas
 * reçoivent exactement le lien d'avant.
 */
export function inviteLinks(code: string, demoSlug?: string | null): InviteLinks {
  const q = `/?c=${encodeURIComponent(code)}`;
  const host = demoSlug || 'demo';
  if (IS_LOCAL) {
    return {
      platformUrl: `http://localhost:3000${q}`,
      demoUrl: `http://${host}.localhost:3000${q}`,
    };
  }
  return {
    platformUrl: `https://${ROOT}${q}`,
    demoUrl: `https://${host}.${ROOT}${q}`,
  };
}
