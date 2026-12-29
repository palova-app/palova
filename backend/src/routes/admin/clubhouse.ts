import { Router, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { requireClubMember, ClubScopedRequest } from '../../middleware/requireClubMember';
import { prisma } from '../../db/prisma';
import { SPONSORS_DIR, LOGOS_DIR, COVERS_DIR, ANNOUNCEMENTS_DIR, ensureUploadDirs, logoUpload } from '../../utils/uploads';
import { reencodeImage } from '../../utils/imagePipeline';
import { processClubLogo, LogoKind } from '../../services/club/clubLogo';
import { clubService, announcementService, sponsorService, asString, handleError } from './shared';

const router = Router({ mergeParams: true });

// --- Annonces ---
router.get('/announcements', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await announcementService.listAdmin(req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});
router.post('/announcements', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.status(201).json(await announcementService.create(req.membership!.clubId, req.body)); } catch (e) { handleError(e, res, next); }
});
// ⚠️ Déclarée AVANT /announcements/:id (sinon Express capture 'reorder' comme :id).
router.patch('/announcements/reorder', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const ids = Array.isArray(req.body?.orderedIds) ? req.body.orderedIds.filter((x: unknown): x is string => typeof x === 'string') : [];
    res.json(await announcementService.reorder(req.membership!.clubId, ids));
  } catch (e) { handleError(e, res, next); }
});
router.patch('/announcements/:id', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await announcementService.update(asString(req.params.id), req.membership!.clubId, req.body)); } catch (e) { handleError(e, res, next); }
});
router.delete('/announcements/:id', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { await announcementService.remove(asString(req.params.id), req.membership!.clubId); res.json({ ok: true }); } catch (e) { handleError(e, res, next); }
});

const announcementImageUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

// Image d'une annonce : upload (JPEG/PNG/WebP, 5 Mo max), remplace l'ancienne.
router.post('/announcements/:id/image', (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  announcementImageUpload.single('image')(req, res, async (err: unknown) => {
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
      const filename = `${asString(req.params.id)}-${Date.now()}.${processed.ext}`;
      await fs.promises.writeFile(path.join(ANNOUNCEMENTS_DIR, filename), processed.buffer);
      const ann = await announcementService.setImage(asString(req.params.id), req.membership!.clubId, `/uploads/announcements/${filename}`);
      res.json(ann);
    } catch (e) { handleError(e, res, next); }
  });
});

// --- Sponsors ---
// Upload d'un logo (JPEG/PNG/WebP, 2 Mo max) → renvoie le chemin /uploads à stocker dans logoUrl.
router.post('/sponsors/logo', (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  logoUpload.single('logo')(req, res, async (err: unknown) => {
    try {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          return void res.status(400).json({ error: 'Image trop lourde (2 Mo max)' });
        }
        return next(err as Error);
      }
      const file = req.file;
      if (!file) {
        return void res.status(400).json({ error: 'Format d’image non supporté (JPEG, PNG ou WebP)' });
      }
      let processed;
      try { processed = await reencodeImage(file.buffer); }
      catch { return void res.status(400).json({ error: 'Format d’image non supporté (JPEG, PNG ou WebP)' }); }
      const filename = `${req.membership!.clubId}-${Date.now()}.${processed.ext}`;
      ensureUploadDirs();
      await fs.promises.writeFile(path.join(SPONSORS_DIR, filename), processed.buffer);
      res.json({ logoUrl: `/uploads/sponsors/${filename}` });
    } catch (e) { handleError(e, res, next); }
  });
});
// Upload d'un logo du club, ré-encodé (PNG, EXIF retirés, plafonné) : icône carrée par défaut,
// ou logotype horizontal (`wide`) / version fond sombre (`wide-dark`). Persiste la colonne
// correspondante immédiatement et renvoie les avertissements non bloquants.
const LOGO_VARIANTS: Record<string, { kind: LogoKind; column: 'logoUrl' | 'logoWideUrl' | 'logoWideDarkUrl' }> = {
  icon:        { kind: 'icon',     column: 'logoUrl' },
  wide:        { kind: 'wide',     column: 'logoWideUrl' },
  'wide-dark': { kind: 'wideDark', column: 'logoWideDarkUrl' },
};
router.post('/club-logo{/:variant}', requireClubMember('ADMIN'), (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  logoUpload.single('logo')(req, res, async (err: unknown) => {
    try {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          return void res.status(400).json({ error: 'Image trop lourde (2 Mo max)' });
        }
        return next(err as Error);
      }
      const spec = LOGO_VARIANTS[asString(req.params.variant ?? 'icon')];
      if (!spec) return void res.status(404).json({ error: 'Variante de logo inconnue' });
      const file = req.file;
      if (!file) return void res.status(400).json({ error: 'Aucun fichier reçu' });

      let processed;
      try { processed = await processClubLogo(file.buffer, spec.kind); }
      catch { return void res.status(400).json({ error: 'Format d’image non supporté (JPEG, PNG ou WebP)' }); }

      const clubId = req.membership!.clubId;
      const prev = await prisma.club.findUnique({ where: { id: clubId }, select: { [spec.column]: true } as any });
      const filename = `${clubId}-${spec.kind === 'wideDark' ? 'wide-dark' : spec.kind}-${Date.now()}.png`;
      ensureUploadDirs();
      await fs.promises.writeFile(path.join(LOGOS_DIR, filename), processed.png);
      const url = `/uploads/logos/${filename}`;
      await clubService.updateClub(clubId, { [spec.column]: url } as any);

      const prevUrl = (prev as any)?.[spec.column] as string | null | undefined;
      if (prevUrl?.startsWith('/uploads/logos/')) {
        fs.promises.unlink(path.join(LOGOS_DIR, path.basename(prevUrl))).catch(() => {});
      }
      res.json({ [spec.column]: url, warnings: processed.warnings });
    } catch (e) { handleError(e, res, next); }
  });
});

// Suppression d'un logotype optionnel (l'icône carrée n'est que remplaçable).
router.delete('/club-logo/:variant', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const spec = LOGO_VARIANTS[asString(req.params.variant)];
    if (!spec || spec.column === 'logoUrl') return void res.status(404).json({ error: 'Variante de logo inconnue' });
    const clubId = req.membership!.clubId;
    const prev = await prisma.club.findUnique({ where: { id: clubId }, select: { [spec.column]: true } as any });
    await clubService.updateClub(clubId, { [spec.column]: null } as any);
    const prevUrl = (prev as any)?.[spec.column] as string | null | undefined;
    if (prevUrl?.startsWith('/uploads/logos/')) {
      fs.promises.unlink(path.join(LOGOS_DIR, path.basename(prevUrl))).catch(() => {});
    }
    res.json({ [spec.column]: null });
  } catch (e) { handleError(e, res, next); }
});
// Upload de la couverture du club (JPEG/PNG/WebP, 2 Mo max) : persiste club.coverImageUrl immédiatement.
router.post('/club-cover', requireClubMember('ADMIN'), (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  logoUpload.single('cover')(req, res, async (err: unknown) => {
    try {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          return void res.status(400).json({ error: 'Image trop lourde (2 Mo max)' });
        }
        return next(err as Error);
      }
      const file = req.file;
      if (!file) {
        return void res.status(400).json({ error: 'Format d’image non supporté (JPEG, PNG ou WebP)' });
      }
      let processed;
      try { processed = await reencodeImage(file.buffer); }
      catch { return void res.status(400).json({ error: 'Format d’image non supporté (JPEG, PNG ou WebP)' }); }
      const clubId = req.membership!.clubId;
      const prev = await prisma.club.findUnique({ where: { id: clubId }, select: { coverImageUrl: true } });
      const filename = `${clubId}-${Date.now()}.${processed.ext}`;
      ensureUploadDirs();
      await fs.promises.writeFile(path.join(COVERS_DIR, filename), processed.buffer);
      const coverImageUrl = `/uploads/covers/${filename}`;
      await clubService.updateClub(clubId, { coverImageUrl });
      // Nettoyage best-effort de l'ancienne couverture uploadée (jamais bloquant).
      if (prev?.coverImageUrl?.startsWith('/uploads/covers/')) {
        fs.promises.unlink(path.join(COVERS_DIR, path.basename(prev.coverImageUrl))).catch(() => {});
      }
      res.json({ coverImageUrl });
    } catch (e) { handleError(e, res, next); }
  });
});
router.get('/sponsors', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await sponsorService.listAdmin(req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});
router.post('/sponsors', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.status(201).json(await sponsorService.create(req.membership!.clubId, req.body)); } catch (e) { handleError(e, res, next); }
});
router.patch('/sponsors/:id', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await sponsorService.update(asString(req.params.id), req.membership!.clubId, req.body)); } catch (e) { handleError(e, res, next); }
});
router.delete('/sponsors/:id', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { await sponsorService.remove(asString(req.params.id), req.membership!.clubId); res.json({ ok: true }); } catch (e) { handleError(e, res, next); }
});


export default router;
