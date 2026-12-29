/**
 * « Ce club peut-il être relancé ? » — miroir client de la règle serveur.
 *
 * ⚠️ **Le serveur reste seul juge** (`FOLLOW_UP_TOO_EARLY`, `campaign.service.ts`) : ce miroir
 * ne sert qu'à ne pas offrir un bouton qui sera refusé, et à dire à partir de QUAND la relance
 * s'ouvrira. Il est gardé aligné par un test qui LIT le fichier backend
 * (`__tests__/lib/platform/prospectFollowUp.test.ts`, modèle `scoreFormat.test.ts`) : changer le délai d'un
 * seul côté fait rougir la suite.
 *
 * ⚠️ Une relance attend **au moins** ce délai, sur les DEUX chemins — la cadence automatique
 * comme le bouton ciblé (décision d'Emil, 2026-09-05). Relancer un club trois jours après la
 * première lettre, c'est le harceler.
 */
export const FOLLOW_UP_AFTER_DAYS = 10;

/** L'instant à partir duquel la relance s'ouvre, ou `null` si rien n'est encore parti. */
export function followUpDueAt(sentAt: string | null): number | null {
  if (!sentAt) return null;
  const t = new Date(sentAt).getTime();
  return Number.isNaN(t) ? null : t + FOLLOW_UP_AFTER_DAYS * 24 * 3600 * 1000;
}

/** Vrai si le délai est passé. Pas de date d'envoi ⇒ jamais (comme le serveur). */
export function followUpDue(sentAt: string | null, now: number): boolean {
  const due = followUpDueAt(sentAt);
  return due !== null && due <= now;
}
