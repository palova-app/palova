import type { GroupChatKind } from './groupChat.service';

// DTO commun aux trois fils de discussion (DM, groupe de tournoi/event, chat de partie ouverte)
// pour la boîte de réception unique. Vit dans son propre module : l'assembleur (inbox.service)
// importe les trois services, et les trois services importent ce DTO — le loger dans
// inbox.service.ts fabriquerait un cycle d'imports.

export type InboxKind = 'dm' | 'group' | 'match';

export interface InboxThreadDTO {
  kind: InboxKind;
  /** conversationId | tournamentId/eventId | reservationId */
  id: string;
  /** Aiguillage des routes du groupe. Absent pour les autres familles. */
  groupKind?: GroupChatKind;
  /** null pour un DM (il n'appartient à aucun club). */
  club: { slug: string; name: string; accentColor: string } | null;
  title: string;
  avatar: { firstName: string; lastName: string; avatarUrl: string | null; seed: string } | null;
  lastMessage: { body: string; hasImage: boolean; mine: boolean; deleted: boolean } | null;
  lastMessageAt: string;
  unreadCount: number;
  state: 'open' | 'closed';
  stateLabel: string | null;
}

export interface InboxSource {
  listInboxThreads(userId: string): Promise<InboxThreadDTO[]>;
  countUnread(userId: string): Promise<number>;
}
