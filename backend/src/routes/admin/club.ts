import { Router, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { ClubPageKind } from '@prisma/client';
import { requireClubMember, ClubScopedRequest } from '../../middleware/requireClubMember';
import { COURTS_DIR, ensureUploadDirs } from '../../utils/uploads';
import { reencodeImage } from '../../utils/imagePipeline';
import { resourceService, clubService, clubPageService, PAGE_KINDS, asString, handleError } from './shared';

const router = Router({ mergeParams: true });

// --- Profil & branding du club ---

router.get('/', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await clubService.getClubForAdmin(req.membership!.clubId));
  } catch (err) { handleError(err, res, next); }
});

router.patch('/', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const club = await clubService.updateClub(req.membership!.clubId, req.body);
    res.json(club);
  } catch (err) { handleError(err, res, next); }
});

// --- Pages de contenu (CGV, mentions légales, confidentialité, offres) ---

router.get('/pages', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await clubPageService.listAdminPages(req.membership!.clubId)); }
  catch (err) { handleError(err, res, next); }
});

// Modèle Palova pré-rempli pour un type (pré-remplir / réinitialiser l'éditeur).
router.get('/pages/:kind/template', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const kind = asString(req.params.kind).toUpperCase() as ClubPageKind;
    if (!PAGE_KINDS.has(kind)) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    const bodyMarkdown = await clubPageService.renderTemplate(req.membership!.clubId, kind);
    res.json({ bodyMarkdown });
  } catch (err) { handleError(err, res, next); }
});

router.put('/pages/:kind', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const kind = asString(req.params.kind).toUpperCase() as ClubPageKind;
    if (!PAGE_KINDS.has(kind)) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    const { bodyMarkdown, published } = req.body;
    res.json(await clubPageService.upsertPage(req.membership!.clubId, kind, { bodyMarkdown, published }, req.user!.id));
  } catch (err) { handleError(err, res, next); }
});

// --- FAQ propre au club ---

router.get('/faq', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await clubPageService.listAdminFaq(req.membership!.clubId)); }
  catch (err) { handleError(err, res, next); }
});

router.post('/faq', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { question, answerMarkdown, category } = req.body;
    res.status(201).json(await clubPageService.createFaqItem(req.membership!.clubId, { question, answerMarkdown, category }));
  } catch (err) { handleError(err, res, next); }
});

// Réordonne — placé AVANT /faq/:id pour ne pas être capturé.
router.patch('/faq/reorder', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { orderedIds } = req.body;
    if (!Array.isArray(orderedIds) || !orderedIds.every((x) => typeof x === 'string')) {
      return void res.status(400).json({ error: 'orderedIds (string[]) requis' });
    }
    await clubPageService.reorderFaq(req.membership!.clubId, orderedIds);
    res.json(await clubPageService.listAdminFaq(req.membership!.clubId));
  } catch (err) { handleError(err, res, next); }
});

// --- Surcharge d'une réponse du socle Palova (masquer / réécrire) ---
// Placées AVANT /faq/:id pour ne pas être capturées.

router.get('/faq/socle', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await clubPageService.listSocleForAdmin(req.membership!.clubId)); }
  catch (err) { handleError(err, res, next); }
});

router.put('/faq/socle/:socleId', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { answerMarkdown, published } = req.body;
    res.json(await clubPageService.upsertSocleOverride(req.membership!.clubId, asString(req.params.socleId), { answerMarkdown, published }));
  } catch (err) { handleError(err, res, next); }
});

router.delete('/faq/socle/:socleId', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await clubPageService.clearSocleOverride(req.membership!.clubId, asString(req.params.socleId))); }
  catch (err) { handleError(err, res, next); }
});

router.patch('/faq/:id', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { question, answerMarkdown, category, published } = req.body;
    res.json(await clubPageService.updateFaqItem(asString(req.params.id), req.membership!.clubId, { question, answerMarkdown, category, published }));
  } catch (err) { handleError(err, res, next); }
});

router.delete('/faq/:id', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { await clubPageService.deleteFaqItem(asString(req.params.id), req.membership!.clubId); res.json({ ok: true }); }
  catch (err) { handleError(err, res, next); }
});

// --- Sports activés ---

router.get('/sports', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await clubService.listClubSports(req.membership!.clubId));
  } catch (err) { handleError(err, res, next); }
});

router.post('/sports', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.body.sportId) return void res.status(400).json({ error: 'sportId requis' });
    const cs = await clubService.addClubSport(req.membership!.clubId, req.body.sportId);
    res.status(201).json(cs);
  } catch (err) { handleError(err, res, next); }
});

// Durées proposées pour un sport du club.
router.patch('/sports/:clubSportId', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    if (!Array.isArray(req.body.durationsMin)) return void res.status(400).json({ error: 'durationsMin (number[]) requis' });
    const cs = await clubService.updateClubSport(asString(req.params.clubSportId), req.membership!.clubId, req.body.durationsMin.map(Number));
    res.json(cs);
  } catch (err) { handleError(err, res, next); }
});

// Enregistrement différé (onglet Sports de /admin/settings) : applique tout le lot en une transaction.
// ⚠️ ADMIN comme POST et PATCH /sports : le lot les contournait, le routeur étant gaté STAFF par
// défaut — et l'écran /admin/settings est déjà réservé aux admins côté navigation.
router.put('/sports', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    if (!Array.isArray(req.body.items)) return void res.status(400).json({ error: 'items (array) requis' });
    const items = req.body.items.map((it: { sportId?: unknown; durationsMin?: unknown }) => ({
      sportId: asString(it?.sportId),
      durationsMin: Array.isArray(it?.durationsMin) ? it.durationsMin.map(Number) : [],
    }));
    const removedSportIds = Array.isArray(req.body.removedSportIds)
      ? req.body.removedSportIds.map(asString)
      : [];
    res.json(await clubService.applySportsBatch(req.membership!.clubId, items, removedSportIds));
  } catch (err) { handleError(err, res, next); }
});

// --- Ressources ---

router.get('/resources', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await resourceService.listClubResources(req.membership!.clubId));
  } catch (err) { handleError(err, res, next); }
});

router.post('/resources', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { clubSportId, name, attributes, price, offPeakPrice, openHour, closeHour, slotStepMin, weeklyHours } = req.body;
    if (!clubSportId) return void res.status(400).json({ error: 'clubSportId requis' });
    const resource = await resourceService.createResource({
      clubId: req.membership!.clubId, clubSportId, name, attributes, price, offPeakPrice, openHour, closeHour, slotStepMin, weeklyHours,
    });
    res.status(201).json(resource);
  } catch (err) { handleError(err, res, next); }
});

// Réordonne les ressources — placé AVANT /resources/:id pour ne pas être capturé.
router.patch('/resources/reorder', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { orderedIds } = req.body;
    if (!Array.isArray(orderedIds) || !orderedIds.every((x) => typeof x === 'string')) {
      return void res.status(400).json({ error: 'orderedIds (string[]) requis' });
    }
    await resourceService.reorderResources(req.membership!.clubId, orderedIds);
    res.json(await resourceService.listClubResources(req.membership!.clubId));
  } catch (err) { handleError(err, res, next); }
});

router.patch('/resources/:id', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    // ⚠️ `weeklyHours` doit figurer AUX DEUX endroits : le corps est recomposé à la main ici,
    // et un champ absent de la recomposition s'enregistre dans le vide, sans erreur.
    // `undefined` = ne pas toucher, `null` = revenir aux horaires du club : les deux comptent.
    const { name, attributes, price, offPeakPrice, openHour, closeHour, slotStepMin, description, sponsorId, weeklyHours } = req.body;
    const resource = await resourceService.updateResource(asString(req.params.id), req.membership!.clubId, {
      name, attributes, price, offPeakPrice, openHour, closeHour, slotStepMin, description, sponsorId, weeklyHours,
    });
    res.json(resource);
  } catch (err) { handleError(err, res, next); }
});

const courtPhotoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

// Photo d'un terrain (JPEG/PNG/WebP, 5 Mo max) : updateResource gère le remplacement du
// fichier précédent + l'invalidation du cache de disponibilité (mêmes garanties que le PATCH).
router.post('/resources/:id/photo', requireClubMember('ADMIN'), (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  courtPhotoUpload.single('photo')(req, res, async (err: unknown) => {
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
      await fs.promises.writeFile(path.join(COURTS_DIR, filename), processed.buffer);
      const resource = await resourceService.updateResource(asString(req.params.id), req.membership!.clubId, {
        photoUrl: `/uploads/courts/${filename}`,
      });
      res.json(resource);
    } catch (e) { handleError(e, res, next); }
  });
});

router.patch('/resources/:id/active', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    if (typeof req.body.isActive !== 'boolean') {
      return void res.status(400).json({ error: 'isActive (boolean) requis' });
    }
    const resource = await resourceService.setResourceActive(
      asString(req.params.id), req.membership!.clubId, req.body.isActive,
    );
    res.json(resource);
  } catch (err) { handleError(err, res, next); }
});

router.delete('/resources/:id', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    await resourceService.deleteResource(asString(req.params.id), req.membership!.clubId);
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});


export default router;
