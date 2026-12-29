/**
 * **Ce que les joueurs voient d'un tournoi** — choisi par le juge-arbitre (2026-09-23), en DEUX
 * réglages indépendants : la liste des paires, et le tableau. Chacun a quatre réponses :
 *
 * | clé      | paires                      | tableau                              |
 * |----------|-----------------------------|--------------------------------------|
 * | `OPEN`   | dès l'inscription           | dès le TIRAGE (avant le 1er match)   |
 * | `DAY_OF` | au lancement / heure de début | au lancement                       |
 * | `MANUAL` | quand le J/A publie         | quand le J/A publie                  |
 * | `NEVER`  | jamais                      | jamais                               |
 *
 * ⚠️ `MANUAL` = caché « pour l'instant », sans échéance : publier, c'est passer à `OPEN`. Ici il se
 * comporte donc comme `NEVER` ; seule change la phrase dite aux joueurs (la liste VIENDRA).
 *
 * Défauts = le comportement d'avant le réglage : paires `OPEN`, tableau `DAY_OF`. Aucun tournoi
 * existant ne change donc d'affichage.
 *
 * ⚠️ **Module PUR, point de passage UNIQUE** : la liste publique des paires, le tableau public,
 * « mon match », le groupe de discussion et la page joueur posent tous la même question. Une
 * seconde réponse écrite à la main ferait voir son adversaire sur son téléphone et pas sur la
 * télé — la famille des « DEUX grilles jumelles ». Miroir client `frontend/lib/tournament/detailsVisibility.ts`,
 * gardé aligné par un test qui LIT ce fichier.
 *
 * ⚠️ **Pas d'enum Prisma, colonnes nullables SANS défaut** (motif `tournamentPalette`) : `null`
 * et « clé inconnue » se résolvent ici, une fois.
 *
 * ⚠️ `NEVER` ne prive jamais un inscrit de SA paire ni de SON match (terrain, heure, adversaire) :
 * sans eux il ne saurait ni avec qui ni contre qui jouer.
 */

/** ⚠️ Une seule instruction, terminée par `;` — la garde frontend parse cette déclaration. */
export type Visibility = 'OPEN' | 'DAY_OF' | 'MANUAL' | 'NEVER';

export const VISIBILITY_ORDER: Visibility[] = ['OPEN', 'DAY_OF', 'MANUAL', 'NEVER'];

export const DEFAULT_PAIRS_VISIBILITY: Visibility = 'OPEN';
export const DEFAULT_DRAW_VISIBILITY: Visibility = 'DAY_OF';

export function isVisibility(v: unknown): v is Visibility {
  return typeof v === 'string' && (VISIBILITY_ORDER as string[]).includes(v);
}

export function resolvePairsVisibility(v: unknown): Visibility {
  return isVisibility(v) ? v : DEFAULT_PAIRS_VISIBILITY;
}

export function resolveDrawVisibility(v: unknown): Visibility {
  return isVisibility(v) ? v : DEFAULT_DRAW_VISIBILITY;
}

const launched = (drawStatus: string) => drawStatus === 'RUNNING' || drawStatus === 'COMPLETED';

/** La liste des paires est-elle publique ? */
export function pairsVisible(
  s: { pairsVisibility: unknown; drawStatus: string; startTime: Date },
  now: Date,
): boolean {
  const v = resolvePairsVisibility(s.pairsVisibility);
  if (v === 'OPEN') return true;
  if (v === 'NEVER' || v === 'MANUAL') return false;
  // Le jour J : le lancement, ou l'heure de début — sinon une épreuve gérée hors du tableau
  // Palova n'ouvrirait jamais sa liste.
  return launched(s.drawStatus) || now.getTime() >= s.startTime.getTime();
}

/**
 * Le tableau est-il public ?
 *
 * ⚠️ En `DAY_OF`, c'est le LANCEMENT qui ouvre, jamais l'heure : le tirage devant la salle peut
 * se faire après l'heure de début, et il ne révélerait plus rien. Un tableau jamais tiré
 * (`NONE`) n'est public dans aucun mode — il n'y a rien à montrer.
 */
export function drawVisible(s: { drawVisibility: unknown; drawStatus: string }): boolean {
  const v = resolveDrawVisibility(s.drawVisibility);
  if (v === 'NEVER' || v === 'MANUAL' || s.drawStatus === 'NONE') return false;
  if (launched(s.drawStatus)) return true;
  return s.drawStatus === 'COMPOSING' && v === 'OPEN';
}

/**
 * « Mon match » (route authentifiée, réservée au binôme confirmé) : servi dès que le tableau est
 * public, ET toujours une fois lancé — même en `NEVER`, l'inscrit doit savoir où et contre qui
 * il joue.
 */
export function myDrawVisible(s: { drawVisibility: unknown; drawStatus: string }): boolean {
  return launched(s.drawStatus) || drawVisible(s);
}
