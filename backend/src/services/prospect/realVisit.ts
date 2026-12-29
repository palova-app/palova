/**
 * « Ce club a-t-il VRAIMENT regardé ? » — module pur, aucun I/O (modèle `personalEmail.ts`).
 *
 * ⚠️ `humanVisitCount > 0` ne suffit PAS, et c'est la leçon du 04/09/2026. Le battement de
 * `InvitePulse` (JavaScript, 5 s après l'affichage) devait écarter les antivirus de messagerie ;
 * il a relevé la barre sans la fermer — les bacs à sable de détonation d'URL (Safe Links,
 * Proofpoint) exécutent du JavaScript. Mesuré en prod sur les 20 relances du 01/09 :
 *
 *   USM Modèle         envoi 12:26:31 → battement 12:27:36  (65 s, 2 pages, 1re == dernière)
 *   Padel Exemple      envoi 12:26:24 → battement 12:27:48  (84 s, 1 page)
 *   Ville-Exemple envoi 12:26:30 → battement 12:27:57  (87 s, 1 page)
 *   Padel des Érables  31 pages du 01/09 au 04/09           ← la seule vraie navigation
 *
 * Ce qui sépare les deux, ce n'est pas le battement : c'est le DÉLAI, la PROFONDEUR et
 * l'ÉTALEMENT. Un scanner détone une URL, une fois, tout de suite. Un humain revient.
 *
 * ⚠️ Point de passage UNIQUE : le compteur affiché sur /superadmin/prospection ET l'alerte
 * envoyée aux super-admins lisent CE juge. Deux jugements jumeaux divergeraient, et on serait
 * prévenu d'une visite que l'écran ne compte pas.
 */

/** Au-delà, le battement n'est plus imputable à la détonation du lien. Marge sur les 60-90 s mesurés. */
export const SCANNER_WINDOW_MS = 3 * 60_000;
/** Un scanner détone une URL ; il ne parcourt pas trois pages. */
export const DEEP_ENOUGH = 3;
/** Première et dernière vue à la même seconde = un seul coup, pas une visite. */
export const SPREAD_MS = 60_000;

export interface VisitFacts {
  humanVisitCount: number;
  firstHumanVisitAt: Date | null;
  lastHumanVisitAt: Date | null;
  sentAt: Date | null;
  followUpAt: Date | null;
}

const ms = (d: Date | null | undefined): number | null => (d ? d.getTime() : null);

/**
 * Le dernier envoi ANTÉRIEUR à la visite.
 *
 * ⚠️ Jamais « le plus récent des deux » : une relance postérieure à la visite ferait alors
 * RECULER un verdict déjà acquis. C'est ce détail qui rend le verdict monotone — et c'est la
 * monotonie qui garantit que l'alerte ne part qu'une fois par prospect.
 */
function lastSendBefore(visitAt: number, f: VisitFacts): number | null {
  const dates = [ms(f.sentAt), ms(f.followUpAt)].filter(
    (t): t is number => t !== null && t <= visitAt,
  );
  return dates.length ? Math.max(...dates) : null;
}

/**
 * Vrai si l'un des trois critères tient : profondeur, étalement, ou délai après l'envoi.
 *
 * ⚠️ Faux négatif ASSUMÉ : un vrai prospect qui clique 90 s après avoir lu, regarde une seule
 * page et s'en va est classé robot. C'est le sens du compromis — ce verdict déclenche un coup de
 * téléphone, mieux vaut un silence qu'un cri au loup.
 */
export function looksLikeRealVisit(f: VisitFacts): boolean {
  if (f.humanVisitCount <= 0) return false;
  if (f.humanVisitCount >= DEEP_ENOUGH) return true;

  const first = ms(f.firstHumanVisitAt);
  const last = ms(f.lastHumanVisitAt);
  if (first !== null && last !== null && last - first >= SPREAD_MS) return true;

  // Aucune date exploitable : on ne peut ni innocenter ni accuser. On n'affirme pas.
  if (last === null) return false;

  const send = lastSendBefore(last, f);
  // Aucun envoi ne précède la visite : elle ne peut pas être la détonation d'un lien qu'on
  // vient d'envoyer (lien transmis, lien retrouvé plus tard…). On la croit.
  if (send === null) return true;
  return last - send > SCANNER_WINDOW_MS;
}
