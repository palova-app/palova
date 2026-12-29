import { Router, Response, NextFunction } from 'express';
import { authMiddleware, AuthRequest, verifyStreamToken, streamToken } from '../../middleware/auth';
import multer from 'multer';
import { groupChatService } from '../../services/chat/groupChat.service';
import { ensureActiveMembership, resolveActiveClub } from '../../services/club/membership';
import { SSEService } from '../../services/infra/sse.service';
import { moderationService, groupChatImageUpload, handleError, asString } from './shared';

const router = Router();

// Groupe de chat post-clôture — tournoi (membres inscrits confirmés uniquement).
router.get('/:slug/tournaments/:id/group-chat/messages', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await resolveActiveClub(asString(req.params.slug), req.user!.id);
    res.json(await groupChatService.getGroupChat(clubId, 'tournament', asString(req.params.id), req.user!.id));
  } catch (err) { handleError(err, res, next); }
});
router.post('/:slug/tournaments/:id/group-chat/messages', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    const body = typeof (req.body as { body?: unknown }).body === 'string' ? (req.body as { body: string }).body : '';
    res.json(await groupChatService.postMessage(clubId, 'tournament', asString(req.params.id), req.user!.id, body));
  } catch (err) { handleError(err, res, next); }
});
router.post('/:slug/tournaments/:id/group-chat/images', authMiddleware, (req: AuthRequest, res: Response, next: NextFunction) => {
  groupChatImageUpload.single('image')(req, res, async (err: unknown) => {
    try {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return void res.status(400).json({ error: 'Image trop lourde (5 Mo max)' });
        return next(err as Error);
      }
      if (!req.file) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
      const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
      const caption = typeof (req.body as { body?: unknown })?.body === 'string' ? (req.body as { body: string }).body : '';
      res.json(await groupChatService.postImageMessage(clubId, 'tournament', asString(req.params.id), req.user!.id, req.file, caption));
    } catch (e) { handleError(e, res, next); }
  });
});
router.get('/:slug/tournaments/:id/group-chat/messages/:messageId/image', async (req: AuthRequest, res: Response) => {
  const userId = await verifyStreamToken(streamToken(req));
  if (!userId) return void res.status(401).end();
  try {
    // Revérifie l'appartenance club COURANTE (comme les 5 routes sœurs) : un GroupChatMember
    // existant ne suffit pas — un joueur bloqué/suspendu depuis doit perdre l'accès aux photos.
    await resolveActiveClub(asString(req.params.slug), userId);
    const { absPath, mime } = await groupChatService.imagePathFor('tournament', asString(req.params.id), userId, asString(req.params.messageId));
    res.sendFile(absPath, { dotfiles: 'allow', headers: { 'Content-Type': mime, 'Cache-Control': 'private, no-store' } });
  } catch { res.status(404).end(); }
});
router.get('/:slug/tournaments/:id/group-chat/stream', async (req: AuthRequest, res: Response) => {
  const userId = await verifyStreamToken(streamToken(req));
  if (!userId) return void res.status(401).end();
  let view: Awaited<ReturnType<typeof groupChatService.getGroupChat>>;
  try {
    const { id: clubId } = await resolveActiveClub(asString(req.params.slug), userId);
    view = await groupChatService.getGroupChat(clubId, 'tournament', asString(req.params.id), userId);
  } catch { return void res.status(403).end(); }
  if (!view.exists) return void res.status(404).end();
  SSEService.getInstance().addGroupChatClient(view.id, userId, res);
});
// Corriger / retirer son message (auteur ; suppression aussi ouverte à l'hôte et au staff).
router.patch('/:slug/tournaments/:id/group-chat/messages/:messageId', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await resolveActiveClub(asString(req.params.slug), req.user!.id);
    const body = typeof (req.body as { body?: unknown }).body === 'string' ? (req.body as { body: string }).body : '';
    res.json(await groupChatService.editMessage(clubId, 'tournament', asString(req.params.id), req.user!.id, asString(req.params.messageId), body));
  } catch (err) { handleError(err, res, next); }
});
router.delete('/:slug/tournaments/:id/group-chat/messages/:messageId', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await resolveActiveClub(asString(req.params.slug), req.user!.id);
    res.json(await groupChatService.deleteMessage(clubId, 'tournament', asString(req.params.id), req.user!.id, asString(req.params.messageId)));
  } catch (err) { handleError(err, res, next); }
});
router.post('/:slug/tournaments/:id/group-chat/messages/:messageId/reactions', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await resolveActiveClub(asString(req.params.slug), req.user!.id);
    const emoji = typeof (req.body as { emoji?: unknown }).emoji === 'string' ? (req.body as { emoji: string }).emoji : '';
    res.json(await groupChatService.addReaction(clubId, 'tournament', asString(req.params.id), req.user!.id, asString(req.params.messageId), emoji));
  } catch (err) { handleError(err, res, next); }
});
router.delete('/:slug/tournaments/:id/group-chat/messages/:messageId/reactions', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await resolveActiveClub(asString(req.params.slug), req.user!.id);
    const emoji = typeof req.query.emoji === 'string' ? req.query.emoji : '';
    res.json(await groupChatService.removeReaction(clubId, 'tournament', asString(req.params.id), req.user!.id, asString(req.params.messageId), emoji));
  } catch (err) { handleError(err, res, next); }
});

// Sourdine du groupe pour le LECTEUR (email + push coupés, cloche gardée).
router.post('/:slug/tournaments/:id/group-chat/mute', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await resolveActiveClub(asString(req.params.slug), req.user!.id);
    const muted = (req.body as { muted?: unknown }).muted === true;
    res.json(await groupChatService.setMuted(clubId, 'tournament', asString(req.params.id), req.user!.id, muted));
  } catch (err) { handleError(err, res, next); }
});
router.post('/:slug/tournaments/:id/group-chat/messages/:messageId/report', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // Revérifie l'appartenance club COURANTE (comme les 5 routes sœurs) : un GroupChatMember
    // existant ne suffit pas — un joueur bloqué/suspendu depuis ne doit plus pouvoir signaler.
    await resolveActiveClub(asString(req.params.slug), req.user!.id);
    const body = req.body as { reason?: unknown; detail?: unknown };
    res.json(await moderationService.reportGroupChatMessage(asString(req.params.messageId), req.user!.id, { reason: body.reason, detail: typeof body.detail === 'string' ? body.detail : null }));
  } catch (err) { handleError(err, res, next); }
});

// Groupe de chat post-clôture — event (membres inscrits confirmés uniquement).
router.get('/:slug/events/:id/group-chat/messages', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await resolveActiveClub(asString(req.params.slug), req.user!.id);
    res.json(await groupChatService.getGroupChat(clubId, 'event', asString(req.params.id), req.user!.id));
  } catch (err) { handleError(err, res, next); }
});
router.post('/:slug/events/:id/group-chat/messages', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    const body = typeof (req.body as { body?: unknown }).body === 'string' ? (req.body as { body: string }).body : '';
    res.json(await groupChatService.postMessage(clubId, 'event', asString(req.params.id), req.user!.id, body));
  } catch (err) { handleError(err, res, next); }
});
router.post('/:slug/events/:id/group-chat/images', authMiddleware, (req: AuthRequest, res: Response, next: NextFunction) => {
  groupChatImageUpload.single('image')(req, res, async (err: unknown) => {
    try {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return void res.status(400).json({ error: 'Image trop lourde (5 Mo max)' });
        return next(err as Error);
      }
      if (!req.file) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
      const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
      const caption = typeof (req.body as { body?: unknown })?.body === 'string' ? (req.body as { body: string }).body : '';
      res.json(await groupChatService.postImageMessage(clubId, 'event', asString(req.params.id), req.user!.id, req.file, caption));
    } catch (e) { handleError(e, res, next); }
  });
});
router.get('/:slug/events/:id/group-chat/messages/:messageId/image', async (req: AuthRequest, res: Response) => {
  const userId = await verifyStreamToken(streamToken(req));
  if (!userId) return void res.status(401).end();
  try {
    // Revérifie l'appartenance club COURANTE (comme les 5 routes sœurs) : un GroupChatMember
    // existant ne suffit pas — un joueur bloqué/suspendu depuis doit perdre l'accès aux photos.
    await resolveActiveClub(asString(req.params.slug), userId);
    const { absPath, mime } = await groupChatService.imagePathFor('event', asString(req.params.id), userId, asString(req.params.messageId));
    res.sendFile(absPath, { dotfiles: 'allow', headers: { 'Content-Type': mime, 'Cache-Control': 'private, no-store' } });
  } catch { res.status(404).end(); }
});
router.get('/:slug/events/:id/group-chat/stream', async (req: AuthRequest, res: Response) => {
  const userId = await verifyStreamToken(streamToken(req));
  if (!userId) return void res.status(401).end();
  let view: Awaited<ReturnType<typeof groupChatService.getGroupChat>>;
  try {
    const { id: clubId } = await resolveActiveClub(asString(req.params.slug), userId);
    view = await groupChatService.getGroupChat(clubId, 'event', asString(req.params.id), userId);
  } catch { return void res.status(403).end(); }
  if (!view.exists) return void res.status(404).end();
  SSEService.getInstance().addGroupChatClient(view.id, userId, res);
});
router.patch('/:slug/events/:id/group-chat/messages/:messageId', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await resolveActiveClub(asString(req.params.slug), req.user!.id);
    const body = typeof (req.body as { body?: unknown }).body === 'string' ? (req.body as { body: string }).body : '';
    res.json(await groupChatService.editMessage(clubId, 'event', asString(req.params.id), req.user!.id, asString(req.params.messageId), body));
  } catch (err) { handleError(err, res, next); }
});
router.delete('/:slug/events/:id/group-chat/messages/:messageId', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await resolveActiveClub(asString(req.params.slug), req.user!.id);
    res.json(await groupChatService.deleteMessage(clubId, 'event', asString(req.params.id), req.user!.id, asString(req.params.messageId)));
  } catch (err) { handleError(err, res, next); }
});
router.post('/:slug/events/:id/group-chat/messages/:messageId/reactions', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await resolveActiveClub(asString(req.params.slug), req.user!.id);
    const emoji = typeof (req.body as { emoji?: unknown }).emoji === 'string' ? (req.body as { emoji: string }).emoji : '';
    res.json(await groupChatService.addReaction(clubId, 'event', asString(req.params.id), req.user!.id, asString(req.params.messageId), emoji));
  } catch (err) { handleError(err, res, next); }
});
router.delete('/:slug/events/:id/group-chat/messages/:messageId/reactions', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await resolveActiveClub(asString(req.params.slug), req.user!.id);
    const emoji = typeof req.query.emoji === 'string' ? req.query.emoji : '';
    res.json(await groupChatService.removeReaction(clubId, 'event', asString(req.params.id), req.user!.id, asString(req.params.messageId), emoji));
  } catch (err) { handleError(err, res, next); }
});

router.post('/:slug/events/:id/group-chat/mute', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await resolveActiveClub(asString(req.params.slug), req.user!.id);
    const muted = (req.body as { muted?: unknown }).muted === true;
    res.json(await groupChatService.setMuted(clubId, 'event', asString(req.params.id), req.user!.id, muted));
  } catch (err) { handleError(err, res, next); }
});
router.post('/:slug/events/:id/group-chat/messages/:messageId/report', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // Revérifie l'appartenance club COURANTE (comme les 5 routes sœurs) : un GroupChatMember
    // existant ne suffit pas — un joueur bloqué/suspendu depuis ne doit plus pouvoir signaler.
    await resolveActiveClub(asString(req.params.slug), req.user!.id);
    const body = req.body as { reason?: unknown; detail?: unknown };
    res.json(await moderationService.reportGroupChatMessage(asString(req.params.messageId), req.user!.id, { reason: body.reason, detail: typeof body.detail === 'string' ? body.detail : null }));
  } catch (err) { handleError(err, res, next); }
});


export default router;
