import { groupChatService, GroupChatKind } from './groupChat.service';
import { MessagingService } from './messaging.service';
import { OpenMatchChatService } from './openMatchChat.service';
import { InboxKind, InboxThreadDTO } from './inbox.types';

// ⚠️ Ni MessagingService ni OpenMatchChatService n'exportent de singleton : chaque routeur
// construit le sien (`new MessagingService()` dans conversations.ts, admin.ts, clubs.ts…).
// On garde cette convention plutôt que d'en introduire une deuxième.
const defaultDm = new MessagingService();
const defaultMatch = new OpenMatchChatService();

/**
 * La boîte de réception unique : trois sources (DM, groupe de tournoi/event, chat de partie
 * ouverte), un seul DTO, un seul tri.
 *
 * ⚠️ L'assembleur ne SAIT rien des trois familles au-delà de leur interface commune
 * (`InboxSource`) : chaque service porte sa propre source. C'est ce qui évite qu'un jour le
 * tri, l'exclusion des fils vides ou le comptage divergent d'une famille à l'autre — même
 * famille de piège que les « DEUX grilles jumelles » des horaires.
 */
export class InboxService {
  constructor(
    private readonly dm = defaultDm,
    private readonly group = groupChatService,
    private readonly match = defaultMatch,
  ) {}

  async list(userId: string): Promise<InboxThreadDTO[]> {
    const [a, b, c] = await Promise.all([
      this.dm.listInboxThreads(userId),
      this.group.listInboxThreads(userId),
      this.match.listInboxThreads(userId),
    ]);
    return [...a, ...b, ...c].sort((x, y) => y.lastMessageAt.localeCompare(x.lastMessageAt));
  }

  async unreadTotal(userId: string): Promise<{ count: number }> {
    const counts = await Promise.all([
      this.dm.countUnread(userId),
      this.group.countUnread(userId),
      this.match.countUnread(userId),
    ]);
    return { count: counts.reduce((s, n) => s + n, 0) };
  }

  async markRead(userId: string, kind: InboxKind, id: string, groupKind?: GroupChatKind): Promise<void> {
    if (kind === 'dm') { await this.dm.markRead(id, userId); return; }
    if (kind === 'match') { await this.match.markRead(id, userId); return; }
    if (kind === 'group') {
      if (groupKind !== 'tournament' && groupKind !== 'event') throw new Error('VALIDATION_ERROR');
      await this.group.markRead(groupKind, id, userId);
      return;
    }
    throw new Error('VALIDATION_ERROR');
  }
}

export const inboxService = new InboxService();
