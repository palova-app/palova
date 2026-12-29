/** Heures minimales laissées aux autres joueurs après une correction tardive. */
export const CORRECTION_FLOOR_HOURS = 12;
/**
 * Au plus tard, un match JAMAIS CONTESTÉ est tranché ce nombre d'heures après sa première
 * saisie. Doit rester supérieur au plancher, sinon la borne mangerait le plancher.
 */
export const CORRECTION_HARD_CAP_HOURS = 48;

/**
 * Nouvelle échéance d'un match JAMAIS CONTESTÉ, après une correction de son score.
 *
 * ⚠️ L'échéance appartient au MATCH, pas à la dernière modification : une correction ne relance
 * pas la fenêtre de confirmation. Deux garde-fous seulement :
 *  - un PLANCHER, pour qu'une correction juste avant l'échéance ne passe pas en force pendant
 *    que les autres dorment ;
 *  - une BORNE DURE, parce que le plancher seul reboucle indéfiniment (h+23 → h+35 → h+47…).
 *    C'est elle qui tue la boucle, sans compteur de corrections à porter ni à expliquer.
 *
 * ⚠️ Ne s'applique PAS à un match déjà contesté (`disputedAt` posé) : celui-là n'a plus
 * d'échéance opérante, `autoValidateDue` l'ignore de toute façon. L'appelant doit conserver
 * son `confirmDeadline` tel quel.
 */
export function correctedDeadline(createdAt: Date, deadline: Date, now: Date): Date {
  const plancher = now.getTime() + CORRECTION_FLOOR_HOURS * 3600 * 1000;
  const borne = createdAt.getTime() + CORRECTION_HARD_CAP_HOURS * 3600 * 1000;
  return new Date(Math.min(Math.max(deadline.getTime(), plancher), borne));
}
