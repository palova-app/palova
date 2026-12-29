// Helpers purs pour le groupe de discussion (tournoi/event) — cf. GroupChatSheet/GroupChatEntryButton.
import type { GroupChatMessage, GroupChatView } from '../api';
import { privateImageQuery } from '../privateImage';

// Même règle que `lib/api.ts` : origine de la page dans le navigateur (le cookie de session
// part tout seul), backend absolu côté serveur. Volontairement SANS import de valeur depuis
// `./api` : les suites qui moquent `@/lib/api` en entier casseraient ce module.
const BASE_URL = typeof window === 'undefined' ? (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001') : '';

/**
 * Insère/remplace un message par id dans une vue existante (même dédoublonnage que l'upsert de
 * GroupChatSheet). Utilisé par TournamentDetailClient/EventDetailClient via `onMessage` : la
 * feuille de discussion est démontée à la fermeture (elle ne conserve pas son état), donc `view`
 * doit rester à jour côté parent pour que la prochaine ouverture reseede avec les messages reçus
 * pendant la session précédente (sinon ils semblent avoir disparu).
 */
export function upsertGroupChatMessage(view: GroupChatView, m: GroupChatMessage): GroupChatView {
  if (!view.exists) return view;
  const i = view.messages.findIndex((x) => x.id === m.id);
  const messages = i === -1 ? [...view.messages, m] : (() => { const next = view.messages.slice(); next[i] = m; return next; })();
  return { ...view, messages };
}

/** URL de la photo d'un message du groupe de discussion (streaming authentifié — les <img> ne posent pas d'Authorization), même pattern que dmImageUrl. */
export function groupChatImageUrl(kind: 'tournament' | 'event', slug: string, objectId: string, messageId: string, token: string): string {
  const segment = kind === 'tournament' ? 'tournaments' : 'events';
  return `${BASE_URL}/api/clubs/${slug}/${segment}/${objectId}/group-chat/messages/${messageId}/image${privateImageQuery(token)}`;
}

/** Traduit un code d'erreur serveur en libellé FR.
 *
 *  ⚠️ Délègue au registre PARTAGÉ par les trois chats (`lib/chat/chatErrors`) : la table locale
 *  qui vivait ici renvoyait le message BRUT pour un code inconnu — « MATCH_NOT_JOINABLE » ou
 *  « Failed to fetch » s'affichaient tels quels à l'utilisateur. */
export { chatErrorLabel as groupChatErrorLabel } from './chatErrors';
