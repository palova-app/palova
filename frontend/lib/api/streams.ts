// URL des flux temps réel et des images privées, extraites de `lib/api.ts` le 2026-10-13.
import { privateImageQuery } from '../privateImage';
import { BASE_URL, tokenQuery } from './client';

// Construit l'URL du flux SSE de notifications (utilisé par la cloche).
export function notificationsStreamUrl(token: string): string {
  return `${BASE_URL}/api/me/notifications/stream${tokenQuery(token)}`;
}

/** URL du flux SSE du chat d'une partie (token en query : EventSource ne pose pas d'en-tête). */
export function chatStreamUrl(slug: string, id: string, token: string): string {
  return `${BASE_URL}/api/clubs/${slug}/open-matches/${id}/chat/stream${tokenQuery(token)}`;
}

/** URL de la photo d'un message du chat de partie (streaming authentifié, même pattern que dmImageUrl/groupChatImageUrl). */
export function openMatchChatImageUrl(slug: string, id: string, messageId: string, token: string): string {
  return `${BASE_URL}/api/clubs/${slug}/open-matches/${id}/chat/messages/${messageId}/image${privateImageQuery(token)}`;
}

/** URL du flux SSE du groupe de discussion (tournoi/event) — même pattern que chatStreamUrl. */
export function groupChatStreamUrl(kind: 'tournament' | 'event', slug: string, objectId: string, token: string): string {
  const segment = kind === 'tournament' ? 'tournaments' : 'events';
  return `${BASE_URL}/api/clubs/${slug}/${segment}/${objectId}/group-chat/stream${tokenQuery(token)}`;
}

/** URL du flux SSE d'une conversation privée (token en query : EventSource ne pose pas d'en-tête). */
export function conversationStreamUrl(conversationId: string, token: string): string {
  return `${BASE_URL}/api/conversations/${conversationId}/stream${tokenQuery(token)}`;
}

/** Flux SSE public des disponibilités d'un club (grille Réserver en direct). */
export function clubAvailabilityStreamUrl(slug: string): string {
  return `${BASE_URL}/api/clubs/${slug}/availability/stream`;
}

/** URL de la photo d'un message privé (streaming authentifié — les <img> ne posent pas d'Authorization). */
export function dmImageUrl(conversationId: string, messageId: string, token: string): string {
  return `${BASE_URL}/api/conversations/${conversationId}/messages/${messageId}/image${privateImageQuery(token)}`;
}
