import { rootDomains } from './rootDomains';

/**
 * Qui exploite CETTE installation : nous (palova.fr), ou un club / un prestataire qui a installé
 * Palova sur son propre serveur (docs/INSTALLER.md) ?
 *
 * ⚠️ Déduit du DOMAINE, jamais d'un réglage de plus à ne pas oublier : une installation tierce ne
 * doit envoyer ni ses alertes, ni ses demandes de support à notre adresse, ni afficher nos
 * coordonnées. `localhost` (développement, tests) se comporte comme palova.fr.
 *
 * Miroir : `frontend/lib/platform/operator.ts` (même règle, gardée par un test qui lit ce fichier).
 */
// `palova.test` / `palova2.test` : notre montage d'essai à deux domaines (développement).
const PALOVA_ROOTS = ['palova.fr', 'palova.app', 'localhost', 'palova.test', 'palova2.test'];

export function isPalovaRoot(root: string): boolean {
  return PALOVA_ROOTS.some((r) => root === r || (r !== 'localhost' && root.endsWith(`.${r}`)));
}

export function isSelfHosted(): boolean {
  return !isPalovaRoot(rootDomains()[0]);
}

const read = (name: string): string => (process.env[name] ?? '').trim();

/** Domaine affiché dans les textes (« monclub.palova.fr »). */
export function siteDomain(): string {
  return isSelfHosted() ? rootDomains()[0] : 'palova.fr';
}

/** Adresse de contact de l'exploitant : alertes, support, mentions de l'hébergeur. */
export function operatorContactEmail(): string {
  if (!isSelfHosted()) return 'contact@palova.fr';
  return read('OPERATOR_CONTACT_EMAIL') || `contact@${rootDomains()[0]}`;
}

/** Nom de l'exploitant, pour les textes légaux. */
export function operatorName(): string {
  return isSelfHosted() ? read('OPERATOR_NAME') || rootDomains()[0] : 'Palova';
}

/** Hébergeur du serveur (nom et adresse), exigé dans les mentions légales des clubs. */
export function operatorHosting(): string {
  return isSelfHosted()
    ? read('OPERATOR_HOSTING') || '**[hébergeur à compléter]**'
    : 'Hetzner Online GmbH, Industriestr. 25, 91710 Gunzenhausen, Allemagne';
}
