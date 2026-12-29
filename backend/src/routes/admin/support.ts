import { Router, Response, NextFunction } from 'express';
import multer from 'multer';
import { requireClubMember, ClubScopedRequest } from '../../middleware/requireClubMember';
import { saveSupportAttachments, MAX_ATTACHMENTS, MAX_ATTACHMENT_BYTES } from '../../services/platform/supportAttachment';
import { assertRateLimit } from '../../services/infra/rateLimit';
import { moderationService, supportService, asString, handleError } from './shared';

const router = Router({ mergeParams: true });

// --- Modération (signalements du chat de partie) ---

router.get('/moderation/reports', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const items = await moderationService.listClubReports(req.membership!.clubId, { status });
    res.json({ items });
  } catch (err) { handleError(err, res, next); }
});

router.post('/moderation/reports/:reportId/resolve', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const action = (req.body as { action?: unknown })?.action;
    if (action !== 'DELETE' && action !== 'REJECT') return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    res.json(await moderationService.resolveClubReport(req.membership!.clubId, asString(req.params.reportId), req.user!.id, action));
  } catch (err) { handleError(err, res, next); }
});

// --- Support : ticket club → Palova (issue GitHub, cf. support.service) ---

const supportAttachmentUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_ATTACHMENT_BYTES } });

router.post('/support/tickets', requireClubMember('STAFF'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    await assertRateLimit('support', req.user!.id, 5, 3600);
  } catch (err) { return void handleError(err, res, next); }

  supportAttachmentUpload.array('files', MAX_ATTACHMENTS)(req, res, async (err: unknown) => {
    try {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') throw new Error('ATTACHMENT_TOO_LARGE');
      if (err instanceof multer.MulterError && err.code === 'LIMIT_UNEXPECTED_FILE') throw new Error('TOO_MANY_ATTACHMENTS');
      if (err) throw err as Error;

      const { category, subject, description } = req.body;
      const files = Array.isArray(req.files) ? req.files : [];
      const attachments = await saveSupportAttachments(files);
      const result = await supportService.createTicket(req.membership!.clubId, req.user!.id, { category, subject, description }, attachments);
      res.status(201).json(result);
    } catch (e) { handleError(e, res, next); }
  });
});


export default router;
