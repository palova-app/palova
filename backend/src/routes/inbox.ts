import { Router, Response, NextFunction } from 'express';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { inboxService } from '../services/chat/inbox.service';
import { GroupChatKind } from '../services/chat/groupChat.service';
import { InboxKind } from '../services/chat/inbox.types';
import { INBOX_ERROR_STATUS } from '../errors/statusTables/inbox';
import { routeErrorHandler } from '../errors/routeErrorHandler';

const handleError = routeErrorHandler(INBOX_ERROR_STATUS);

// Boîte de réception unique (DM + groupes + parties), scope « moi ». Monté sur /api/me.
export const inboxRouter = Router();

// ⚠️ /inbox/unread AVANT /inbox et /inbox/read : sinon Express confond ces segments avec un
// futur `:id` — même précaution que /open-matches/unread-count (cf. clubs.ts, historique).
inboxRouter.get('/inbox/unread', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await inboxService.unreadTotal(req.user!.id)); }
  catch (err) { handleError(err, res, next); }
});

inboxRouter.get('/inbox', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await inboxService.list(req.user!.id)); }
  catch (err) { handleError(err, res, next); }
});

inboxRouter.post('/inbox/read', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  const { kind, id, groupKind } = req.body as { kind?: unknown; id?: unknown; groupKind?: unknown };
  try {
    if (typeof kind !== 'string' || typeof id !== 'string' || !id) throw new Error('VALIDATION_ERROR');
    await inboxService.markRead(req.user!.id, kind as InboxKind, id, groupKind as GroupChatKind | undefined);
    // JSON, jamais 204 : le client (request<T>()) appelle .json() sans condition sur toute
    // réponse 2xx — un corps vide y lèverait une SyntaxError.
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});
