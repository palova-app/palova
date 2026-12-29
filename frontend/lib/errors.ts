/**
 * Message affichable par un humain, à partir de ce qu'un `catch` a attrapé.
 *
 * ⚠️ Deux fuites à empêcher, toutes deux constatées à l'écran le 2026-08-10 :
 *  • « Failed to fetch » — le libellé natif de `fetch` quand le réseau tombe. Il s'affichait
 *    tel quel au gérant sur « Ventes & journée » : de l'anglais technique dans un back-office
 *    français, qui ne dit pas quoi faire et fait douter des chiffres affichés au-dessus.
 *  • un code serveur `UPPER_SNAKE_CASE` non traduit — du jargon interne, jamais une phrase.
 *
 * Un message déjà rédigé en français (posé par le code appelant) passe INCHANGÉ : c'est lui
 * qui en sait le plus.
 */

/** Libellés natifs de `fetch` selon les navigateurs — aucun n'est affichable. */
const NETWORK_MESSAGES = [
  'failed to fetch',            // Chrome / Edge
  'networkerror when attempting to fetch resource.', // Firefox
  'load failed',                // Safari
  'network request failed',
  'the internet connection appears to be offline.',
];

const COMMON_FR: Record<string, string> = {
  TASK_CHANGED: 'Un collègue a modifié cette tâche. Fermez cette fiche et actualisez la liste avant de reprendre vos changements.',
  TASK_NOT_FOUND: 'Cette tâche n’est plus disponible dans ce club.',
  TASK_ASSIGNEE_INVALID: 'Ce responsable ne fait plus partie de l’équipe. Choisissez une autre personne.',
  BROADCAST_EMAIL_DISABLED: 'L’envoi par email est désactivé. Vous pouvez préparer et prévisualiser votre message.',
  CASH_SESSION_CHANGED: 'La journée a été modifiée par un autre opérateur. Actualisez avant de continuer.',
  CASH_SESSION_CLOSED: 'Cette journée est déjà clôturée.',
  CASH_SESSION_NOT_OPEN: 'Ouvrez la journée avant de la clôturer.',
  CASH_SESSION_NOT_CLOSED: 'Cette journée est déjà ouverte.',
  FORBIDDEN: 'Vous n’avez pas les droits pour cette action.',
  UNAUTHORIZED: 'Votre session a expiré : reconnectez-vous.',
  NOT_FOUND: 'Cet élément n’existe plus.',
  VALIDATION_ERROR: 'Certaines informations sont invalides.',
  RATE_LIMITED: 'Trop de tentatives : réessayez dans un instant.',
};

/** true si le message ressemble à un code serveur (`UPPER_SNAKE_CASE`), pas à une phrase. */
export function isServerCode(message: string): boolean {
  return /^[A-Z][A-Z0-9_]*$/.test(message);
}

export function humanError(err: unknown, dictionary?: Record<string, string>): string {
  const raw = (err instanceof Error ? err.message : typeof err === 'string' ? err : '') ?? '';
  const message = raw.trim();
  if (!message) return 'Une erreur est survenue.';

  if (NETWORK_MESSAGES.includes(message.toLowerCase())) {
    return 'Connexion perdue : vérifiez votre réseau, puis réessayez.';
  }
  const known = dictionary?.[message] ?? COMMON_FR[message];
  if (known) return known;
  // Un code non traduit ne doit pas fuir à l'écran ; une vraie phrase, si.
  return isServerCode(message) ? 'Une erreur est survenue. Réessayez.' : message;
}
