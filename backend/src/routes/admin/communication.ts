import { Router, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { requireClubMember, ClubScopedRequest } from '../../middleware/requireClubMember';
import { prisma } from '../../db/prisma';
import { EMAIL_IMAGES_DIR, ensureUploadDirs } from '../../utils/uploads';
import { reencodeImage } from '../../utils/imagePipeline';
import { broadcastService, emailTemplateService, asString, handleError } from './shared';

const router = Router({ mergeParams: true });

// --- Broadcast (message à tous les membres actifs) ---
// Ouvert au STAFF (décision 2026-07-13, même mouvement que /emails) : le staff anime la
// communication du club au quotidien. Action à fort impact (notifie tous les membres).
router.post('/broadcast', requireClubMember('STAFF'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { title, bodyHtml, url, channels, recipientUserIds, kind } = req.body ?? {};
    const result = await broadcastService.send(
      req.membership!.clubId,
      req.user!.id,
      {
        title,
        bodyHtml,
        url: typeof url === 'string' ? url : null,
        recipientUserIds,
        kind: kind === 'COMMERCIAL' ? 'COMMERCIAL' : 'INFO',
        channels,
      },
    );
    res.json(result);
  } catch (err) { handleError(err, res, next); }
});

// Aperçu de l'email de diffusion (rendu serveur, sans envoi) → { html }.
router.post('/broadcast/preview', requireClubMember('STAFF'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { title, bodyHtml, url, sampleUserId } = req.body ?? {};
    res.json(await broadcastService.preview(req.membership!.clubId, {
      title: typeof title === 'string' ? title : '',
      bodyHtml: typeof bodyHtml === 'string' ? bodyHtml : '',
      url: typeof url === 'string' ? url : null,
      sampleUserId,
    }));
  } catch (err) { handleError(err, res, next); }
});

// Aperçu d'audience avant envoi : qui recevra quoi (email/cloche) selon la catégorie et le ciblage.
router.post('/broadcast/audience', requireClubMember('STAFF'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { recipientUserIds, kind, channels } = req.body ?? {};
    res.json(await broadcastService.audience(req.membership!.clubId, {
      recipientUserIds,
      kind: kind === 'COMMERCIAL' ? 'COMMERCIAL' : 'INFO',
      channels,
    }));
  } catch (err) { handleError(err, res, next); }
});

router.get('/broadcasts', requireClubMember('STAFF'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const [recipientCount, items] = await Promise.all([
      broadcastService.countActiveMembers(req.membership!.clubId),
      broadcastService.history(req.membership!.clubId),
    ]);
    res.json({ recipientCount, items });
  } catch (err) { handleError(err, res, next); }
});

// --- Emails automatiques personnalisables (STAFF et +) ---

router.get('/emails', requireClubMember('STAFF'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const items = await emailTemplateService.listForAdmin(req.membership!.clubId);
    res.json({ items });
  } catch (err) { handleError(err, res, next); }
});

router.get('/emails/:type', requireClubMember('STAFF'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await emailTemplateService.getForAdmin(req.membership!.clubId, asString(req.params.type)));
  } catch (err) { handleError(err, res, next); }
});

router.put('/emails/:type', requireClubMember('STAFF'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { subject, heading, bodyHtml, ctaLabel, footerNote } = req.body;
    const result = await emailTemplateService.upsert(req.membership!.clubId, asString(req.params.type), {
      subject, heading, bodyHtml, ctaLabel, footerNote,
    });
    res.json(result);
  } catch (err) { handleError(err, res, next); }
});

router.delete('/emails/:type', requireClubMember('STAFF'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    await emailTemplateService.remove(req.membership!.clubId, asString(req.params.type));
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

router.post('/emails/:type/preview', requireClubMember('STAFF'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { subject, heading, bodyHtml, ctaLabel, footerNote } = req.body;
    res.json(await emailTemplateService.renderPreview(req.membership!.clubId, asString(req.params.type), {
      subject, heading, bodyHtml, ctaLabel: ctaLabel ?? null, footerNote: footerNote ?? null,
    }));
  } catch (err) { handleError(err, res, next); }
});

router.post('/emails/:type/test', requireClubMember('STAFF'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { subject, heading, bodyHtml, ctaLabel, footerNote } = req.body;
    const me = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { email: true } });
    if (!me?.email) throw new Error('VALIDATION_ERROR');
    await emailTemplateService.sendTest(req.membership!.clubId, asString(req.params.type), {
      subject, heading, bodyHtml, ctaLabel: ctaLabel ?? null, footerNote: footerNote ?? null,
    }, me.email);
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

const emailImageUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

// Image insérée dans le corps d'un email personnalisé (JPEG/PNG/WebP, 5 Mo max) → { url }.
router.post('/emails/images', requireClubMember('STAFF'), (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  emailImageUpload.single('image')(req, res, async (err: unknown) => {
    try {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          return void res.status(400).json({ error: 'Image trop lourde (5 Mo max)' });
        }
        return next(err as Error);
      }
      const file = req.file;
      if (!file) return void res.status(400).json({ error: 'Format d’image non supporté (JPEG, PNG ou WebP)' });
      let processed;
      try { processed = await reencodeImage(file.buffer); }
      catch { return void res.status(400).json({ error: 'Format d’image non supporté (JPEG, PNG ou WebP)' }); }
      ensureUploadDirs();
      const filename = `${req.membership!.clubId}-${Date.now()}.${processed.ext}`;
      await fs.promises.writeFile(path.join(EMAIL_IMAGES_DIR, filename), processed.buffer);
      res.json({ url: `/uploads/email-images/${filename}` });
    } catch (e) { handleError(e, res, next); }
  });
});


export default router;
