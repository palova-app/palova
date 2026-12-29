import { Router, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { requireClubMember, ClubScopedRequest } from '../../middleware/requireClubMember';
import { prisma } from '../../db/prisma';
import { CLUB_PHOTOS_DIR, ensureUploadDirs } from '../../utils/uploads';
import { reencodeImage } from '../../utils/imagePipeline';
import { presentationService, onboardingService, asString, handleError } from './shared';
import { platformFeeStatement } from '../../services/caisse/platformFeeStatement.service';
import { issuePlatformFeeInvoice, renderPlatformFeeInvoicePdf, invoiceNumberLabel } from '../../services/caisse/platformFeeInvoice.service';

const router = Router({ mergeParams: true });

// --- Relevé des frais de réservation en ligne Palova (ADMIN, comme la comptabilité) ---
router.get('/platform-fees', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : undefined;
    res.json(await platformFeeStatement(req.membership!.clubId, month));
  } catch (e) { handleError(e, res, next); }
});

// Facture PDF d'un mois CLOS (émise à la volée si le job du 1er ne l'a pas encore fait).
router.get('/platform-fees/invoices/:month', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const month = asString(req.params.month);
    if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('VALIDATION_ERROR');
    const inv = await issuePlatformFeeInvoice(req.membership!.clubId, month);
    if (!inv) throw new Error('NOTHING_TO_INVOICE');
    const pdf = await renderPlatformFeeInvoicePdf(inv);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="facture-palova-${invoiceNumberLabel(inv)}.pdf"`);
    res.send(pdf);
  } catch (e) { handleError(e, res, next); }
});

// --- Page club (présentation + galerie) — ouvert au STAFF (décision 2026-07-13) ---
const clubPhotoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

router.get('/presentation', requireClubMember('STAFF'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await presentationService.getAdmin(req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});
router.patch('/presentation', requireClubMember('STAFF'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await presentationService.updateText(req.membership!.clubId, req.body)); } catch (e) { handleError(e, res, next); }
});
router.post('/photos', requireClubMember('STAFF'), (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  clubPhotoUpload.single('photo')(req, res, async (err: unknown) => {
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
      await fs.promises.writeFile(path.join(CLUB_PHOTOS_DIR, filename), processed.buffer);
      const photo = await presentationService.addPhoto(req.membership!.clubId, `/uploads/club-photos/${filename}`, req.body?.caption);
      res.status(201).json(photo);
    } catch (e) { handleError(e, res, next); }
  });
});
router.patch('/photos/:id', requireClubMember('STAFF'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await presentationService.updatePhoto(req.membership!.clubId, asString(req.params.id), req.body)); } catch (e) { handleError(e, res, next); }
});
router.delete('/photos/:id', requireClubMember('STAFF'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { await presentationService.removePhoto(req.membership!.clubId, asString(req.params.id)); res.json({ ok: true }); } catch (e) { handleError(e, res, next); }
});

// ---- Guide de démarrage (onboarding) ----
router.get('/onboarding-status', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await onboardingService.getStatus(req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});


export default router;
