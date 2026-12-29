import { isClubPublicPath } from '../session/authGate';

// Chemins qui restent atteignables même quand le club n'a pas publié son site.
//
// ⚠️ Les PORTES (`/login`, `/register`, `/forgot-password`, `/session-bridge`) : sans elles,
// personne ne peut devenir « des nôtres », le gérant compris — il se retrouverait enfermé
// dehors de son propre site.
//
// ⚠️ Les PAGES LÉGALES : le pied de tous les emails du club renvoie vers `/confidentialite`
// (obligation posée le 2026-08-04, `renderLayout`). Les fermer casserait une conformité qu'on
// vient d'établir, et elles ne divulguent rien du club.
//
// `/register` reste ouvert à dessein : un inconnu qui s'inscrirait sur un club en préparation
// ne récolte rien (le club est vide), là où le fermer risquerait de casser le parcours d'un
// membre invité, pour un gain nul.
const ALWAYS_OPEN = [
  '/login', '/register', '/forgot-password', '/session-bridge',
  '/mentions-legales', '/confidentialite', '/cgu', '/cgv',
];

/**
 * Ce chemin passe-t-il par la page « ouverture prochaine » quand le club n'est pas publié ?
 *
 * Vrai pour les chemins PUBLICS d'un hôte club, moins les portes et les pages légales. Les
 * chemins privés (`/admin`, `/me`…) sont déjà gardés par la connexion : un lecteur qui y
 * accède est forcément identifié, et le verrou de publication n'a rien à y ajouter — d'où
 * `false`, qui veut dire « ce n'est pas à moi de décider », pas « ouvert ».
 *
 * ⚠️ `/reserver` a changé de camp le 2026-08-10 en devenant public : la grille tombe désormais
 * sous ce verrou. C'est ce qui empêche un club « en préparation » d'exposer ses terrains, ses
 * prix et ses créneaux à tout internet — la contrepartie exacte de son ouverture.
 *
 * Fonction pure : le layout serveur qui la consomme n'est pas testable directement, la
 * décision l'est — même découpage que `siteLock.ts` et `robotsRules.ts`.
 */
export function siteGateApplies(pathname: string): boolean {
  if (ALWAYS_OPEN.some((p) => pathname === p || pathname.startsWith(p + '/'))) return false;
  return isClubPublicPath(pathname);
}
