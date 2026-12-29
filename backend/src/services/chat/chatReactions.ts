/**
 * Réactions emoji — la partie PURE, partagée par les TROIS fils (messagerie privée, chat de
 * partie ouverte, groupe d'épreuve).
 *
 * ⚠️ Le regroupement par emoji existait en DEUX exemplaires dans `messaging.service` (une fois
 * pour la liste des messages, une fois pour le rafraîchissement d'un message) : le sortir ici
 * est ce qui évite d'en fabriquer six en ouvrant les réactions aux deux autres fils. Même
 * famille que les « DEUX grilles jumelles ».
 */

/** Une réaction telle que les trois fils la servent : un emoji, et QUI l'a posé. */
export interface ReactionDTO {
  emoji: string;
  userIds: string[];
}

/** Un emoji plus long que ça n'en est pas un — c'est une phrase déguisée en réaction. */
export const MAX_EMOJI_LEN = 16;

/**
 * Regroupe des lignes brutes par emoji, dans l'ordre où elles ont été posées. PUR.
 *
 * ⚠️ L'ordre des lignes fait l'ordre des pastilles à l'écran : les appelants lisent donc
 * toujours en `createdAt: 'asc'`, sinon les pastilles se réordonnent à chaque rafraîchissement.
 */
export function groupReactions(rows: { emoji: string; userId: string }[]): ReactionDTO[] {
  const byEmoji = new Map<string, string[]>();
  for (const r of rows) {
    if (!byEmoji.has(r.emoji)) byEmoji.set(r.emoji, []);
    byEmoji.get(r.emoji)!.push(r.userId);
  }
  return [...byEmoji.entries()].map(([emoji, userIds]) => ({ emoji, userIds }));
}

/** Normalise l'emoji reçu du client. Lève `VALIDATION_ERROR` si ce n'en est pas un. */
export function normalizeEmoji(emoji: string): string {
  const e = (emoji ?? '').trim();
  if (!e || e.length > MAX_EMOJI_LEN) throw new Error('VALIDATION_ERROR');
  return e;
}
