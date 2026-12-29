// Décision du verrou d'invitation, isolée de NextRequest pour être testable — même
// découpage que `siteLock.ts`.

export type InviteDecision = 'claim-code' | 'allow' | 'invitation';

export interface InviteInput {
  /** Le verrou d'accès privé s'applique-t-il à cet hôte ? (cf. `lockApplies`) */
  locked: boolean;
  /** Code présent dans l'URL (`?c=`), déjà extrait. */
  code: string | null;
  /** Le cookie d'invitation est-il signé valide et non périmé ? */
  cookieValid: boolean;
  /**
   * Des identifiants `SITE_USER`/`SITE_PASS` corrects accompagnent-ils la requête ?
   * Notre porte de service : sans elle, activer le mécanisme d'invitation retire toute
   * autre voie d'accès, y compris vers l'écran qui fabrique les codes.
   */
  basicAuthOk?: boolean;
  /**
   * La requête vient-elle d'un robot d'aperçu social (`isSocialCrawler`), SUR UN CHEMIN DÉJÀ
   * PUBLIC ? Le croisement des deux conditions est fait par l'appelant (`proxy.ts`) : ici,
   * c'est un simple drapeau.
   */
  crawler?: boolean;
  /** Le chemin est-il ouvert à tous malgré le verrou ? (cf. `isOpenToAll`) */
  openToAll?: boolean;
  /**
   * La session est-elle celle d'un super-admin (vérifié par le backend) ? Il passe sans code
   * (2026-12-08) : sinon Emil, sans cookie d'invitation sur un nouvel appareil, ne peut plus
   * atteindre `/superadmin` — l'écran même qui fabrique les codes.
   */
  superAdmin?: boolean;
}

/**
 * ⚠️ `claim-code` passe AVANT `allow` même quand l'hôte n'est pas verrouillé : le code n'est
 * pas qu'une porte, c'est le compteur de visites. Le jour où la plateforme s'ouvrira au
 * public, les liens déjà envoyés doivent continuer de dire qui est venu.
 * ⚠️ `crawler` passe avant TOUT, `claim-code` compris : un robot d'aperçu ne clique pas, il ne
 * doit ni compter comme la visite d'un prospect ni recevoir de cookie — et sans son passage,
 * l'aperçu d'un lien partagé est celui de la page « sur invitation » (constaté le 2026-08-18 :
 * la carte de partie n'avait jamais été vue par personne en production).
 */
export function inviteDecision({ locked, code, cookieValid, basicAuthOk, crawler, openToAll, superAdmin }: InviteInput): InviteDecision {
  if (crawler) return 'allow';
  if (code) return 'claim-code';
  if (!locked || cookieValid || basicAuthOk || openToAll || superAdmin) return 'allow';
  return 'invitation';
}

/**
 * Les pages de la PLATEFORME ouvertes à tous, même quand le site est « sur invitation ».
 *
 * ⚠️ `/pour-les-clubs` (Emil, 2026-09-24) : la lettre de prospection renvoie vers Facebook,
 * LinkedIn et Instagram, et un gérant qui arrive par là n'a pas de code — il tombait sur la page
 * « sur invitation » au lieu de la page faite pour lui. Le reste du site reste fermé.
 * ⚠️ Plateforme seulement : sur un hôte club, `/pour-les-clubs` renvoie vers le site du club, qui
 * doit rester derrière son verrou (c'est tout l'objet de `SITE_LOCK_SLUGS`).
 * ⚠️ Chemin EXACT, jamais un préfixe : une liste qui s'ouvre par préfixe finit par ouvrir plus
 * qu'on ne l'a décidé.
 */
// `/clubs/new` et `/tarifs` suivent : ce sont les deux destinations des boutons de la page. Sans
// elles, le visiteur venu des réseaux lit la page puis tombe sur « sur invitation » au premier clic.
// (`/clubs/new` sert la DEMANDE d'ouverture tant que CLUB_SELF_SIGNUP est fermé, le cas en prod.)
const OPEN_TO_ALL_PATHS = ['/pour-les-clubs', '/clubs/new', '/tarifs'];

export function isOpenToAll(slug: string | null, pathname: string): boolean {
  if (slug) return false;
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return OPEN_TO_ALL_PATHS.includes(path);
}

/**
 * Les PORTES de connexion de la plateforme, ouvertes malgré le verrou d'invitation (2026-12-08) :
 * sans elles, un super-admin dont la session a expiré ne peut plus se connecter pour passer
 * (cf. `superAdmin`). Elles ne montrent rien du produit. Chemin exact, comme `isOpenToAll`.
 */
const AUTH_DOORS = ['/login', '/forgot-password', '/reset-password'];

export function isAuthDoor(slug: string | null, pathname: string): boolean {
  if (slug) return false;
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return AUTH_DOORS.includes(path);
}
