import { Router, Response, NextFunction } from 'express';
import { leagueOf, nameKeyOf } from '../fftRanking';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { requireClubMember, ClubScopedRequest } from '../../middleware/requireClubMember';
import { OFFERS_DIR, ensureUploadDirs } from '../../utils/uploads';
import { reencodeImage } from '../../utils/imagePipeline';
import { clubService, packageService, memberStatsService, memberNotesService, coachService, broadcastService, subscriptionService, preRegistrations, promotionService, fftRanking, asString, handleError } from './shared';

const router = Router({ mergeParams: true });

// --- Offres prépayées (carnets / porte-monnaie) ---
router.get('/packages/templates', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await packageService.listTemplates(req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});
router.post('/packages/templates', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.status(201).json(await packageService.createTemplate(req.membership!.clubId, req.body)); } catch (e) { handleError(e, res, next); }
});
router.patch('/packages/templates/:id', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await packageService.updateTemplate(asString(req.params.id), req.membership!.clubId, req.body)); } catch (e) { handleError(e, res, next); }
});

const offerImageUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

// Affiche d'une offre prépayée : upload (JPEG/PNG/WebP, 5 Mo max), remplace l'ancienne.
router.post('/packages/templates/:id/image', requireClubMember('ADMIN'), (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  offerImageUpload.single('image')(req, res, async (err: unknown) => {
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
      await fs.promises.writeFile(path.join(OFFERS_DIR, filename), processed.buffer);
      const tpl = await packageService.setImage(asString(req.params.id), req.membership!.clubId, `/uploads/offers/${filename}`);
      res.json(tpl);
    } catch (e) { handleError(e, res, next); }
  });
});

// Soldes actifs du club (pour les boutons d'encaissement rapide par joueur).
router.get('/packages/active', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await packageService.listActiveByClub(req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});

// --- Abonnements (plans configurables) ---
router.get('/subscription-plans', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await subscriptionService.listPlans(req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});
router.post('/subscription-plans', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.status(201).json(await subscriptionService.createPlan(req.membership!.clubId, req.body)); } catch (e) { handleError(e, res, next); }
});
router.patch('/subscription-plans/:id', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await subscriptionService.updatePlan(asString(req.params.id), req.membership!.clubId, req.body)); } catch (e) { handleError(e, res, next); }
});

// --- Promotions datées (remise sur terrains) ---
router.get('/promotions', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await promotionService.listPromotions(req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});
router.post('/promotions', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.status(201).json(await promotionService.createPromotion(req.membership!.clubId, req.body)); } catch (e) { handleError(e, res, next); }
});
router.patch('/promotions/:id', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await promotionService.updatePromotion(asString(req.params.id), req.membership!.clubId, req.body)); } catch (e) { handleError(e, res, next); }
});
router.delete('/promotions/:id', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await promotionService.deletePromotion(asString(req.params.id), req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});

// Affiche d'un abonnement : upload (JPEG/PNG/WebP, 5 Mo max), remplace l'ancienne.
router.post('/subscription-plans/:id/image', requireClubMember('ADMIN'), (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  offerImageUpload.single('image')(req, res, async (err: unknown) => {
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
      await fs.promises.writeFile(path.join(OFFERS_DIR, filename), processed.buffer);
      const plan = await subscriptionService.setImage(asString(req.params.id), req.membership!.clubId, `/uploads/offers/${filename}`);
      res.json(plan);
    } catch (e) { handleError(e, res, next); }
  });
});

// --- Pré-inscriptions (file du club) — rang STAFF, comme la caisse qui encaisse ensuite.
router.get('/pre-registrations', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await preRegistrations.listForClub(req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});
router.post('/pre-registrations/:id/accept', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await preRegistrations.accept(req.membership!.clubId, asString(req.params.id), req.user!.id)); } catch (e) { handleError(e, res, next); }
});
router.post('/pre-registrations/:id/refuse', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await preRegistrations.refuse(req.membership!.clubId, asString(req.params.id), req.user!.id, req.body?.note ?? null)); } catch (e) { handleError(e, res, next); }
});

// Vente / liste des abonnements d'un membre
// Classement FFT d'un membre — le club confirme au nom du joueur, sans jamais écraser son choix.
router.get('/members/:userId/fft-ranking', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const userId = asString(req.params.userId);
    await fftRanking.assertClubMember(req.membership!.clubId, userId);
    res.json(await fftRanking.stateFor(userId));
  } catch (e) { handleError(e, res, next); }
});

router.post('/members/:userId/fft-ranking/confirm', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const userId = asString(req.params.userId);
    await fftRanking.assertClubMember(req.membership!.clubId, userId);
    await fftRanking.confirm(userId, leagueOf(req.body), { userId: req.user!.id, source: 'CLUB' }, nameKeyOf(req.body));
    res.json({ ok: true });
  } catch (e) { handleError(e, res, next); }
});

router.post('/members/:userId/fft-ranking/reject', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const userId = asString(req.params.userId);
    await fftRanking.assertClubMember(req.membership!.clubId, userId);
    await fftRanking.reject(userId, leagueOf(req.body), { userId: req.user!.id, source: 'CLUB' }, nameKeyOf(req.body));
    res.json({ ok: true });
  } catch (e) { handleError(e, res, next); }
});

router.get('/members/:userId/subscriptions', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await subscriptionService.listMemberSubscriptions(req.membership!.clubId, asString(req.params.userId))); } catch (e) { handleError(e, res, next); }
});
router.post('/members/:userId/subscriptions', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.status(201).json(await subscriptionService.sellSubscription(req.membership!.clubId, asString(req.params.userId), { ...req.body, createdByUserId: req.user!.id })); } catch (e) { handleError(e, res, next); }
});

// --- Cycle de vie d'un abonnement (pilotage /admin/abonnes) ---
router.get('/subscriptions/overview', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await subscriptionService.overview(req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});
router.post('/subscriptions/:id/renew', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await subscriptionService.renewSubscription(asString(req.params.id), req.membership!.clubId, { ...req.body, createdByUserId: req.user!.id })); } catch (e) { handleError(e, res, next); }
});
router.post('/subscriptions/:id/change', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await subscriptionService.changeSubscription(asString(req.params.id), req.membership!.clubId, { ...req.body, createdByUserId: req.user!.id })); } catch (e) { handleError(e, res, next); }
});
// Arrêt PROGRAMMÉ : geste normal (les droits courent jusqu'à `cancelAt`). Seuls OWNER/ADMIN
// peuvent franchir une fin d'engagement ; le STAFF reçoit COMMITMENT_NOT_ENDED.
router.post('/subscriptions/:id/schedule-cancel', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const cancelAt = new Date(req.body?.cancelAt);
    if (isNaN(cancelAt.getTime())) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    const role = req.membership!.role;
    res.json(await subscriptionService.scheduleCancel(asString(req.params.id), req.membership!.clubId, {
      cancelAt, actorUserId: req.user!.id, canForce: role === 'OWNER' || role === 'ADMIN',
    }));
  } catch (e) { handleError(e, res, next); }
});
router.post('/subscriptions/:id/cancel', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await subscriptionService.cancelSubscription(asString(req.params.id), req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});

// Soldes d'un membre + vente d'une offre en caisse.
router.get('/members/:userId/packages', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await packageService.listMemberPackages(req.membership!.clubId, asString(req.params.userId))); } catch (e) { handleError(e, res, next); }
});
router.post('/members/:userId/packages', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.status(201).json(await packageService.sellPackage(req.membership!.clubId, asString(req.params.userId), { ...req.body, createdByUserId: req.user!.id })); } catch (e) { handleError(e, res, next); }
});
// Recharge d'un solde existant (top-up encaissé) — tout STAFF.
router.post('/members/:userId/packages/:packageId/recharge', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.status(201).json(await packageService.rechargePackage(req.membership!.clubId, asString(req.params.userId), asString(req.params.packageId), req.body, req.user!.id)); } catch (e) { handleError(e, res, next); }
});
// Correction d'un solde (sans argent, journalisée dans les notes) — tout STAFF.
router.post('/members/:userId/packages/:packageId/adjust', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await packageService.adjustPackage(req.membership!.clubId, asString(req.params.userId), asString(req.params.packageId), req.body, req.user!.id)); } catch (e) { handleError(e, res, next); }
});

// Passif d'un joueur : activité, finances, niveau, fidélité (un seul payload).
router.get('/members/:userId/history', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await memberStatsService.getMemberHistory(req.membership!.clubId, asString(req.params.userId))); } catch (e) { handleError(e, res, next); }
});

// Derniers messages de diffusion adressés à ce membre (fiche 360).
router.get('/members/:userId/broadcasts', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await broadcastService.receivedBy(req.membership!.clubId, asString(req.params.userId))); } catch (e) { handleError(e, res, next); }
});

// Commentaires staff sur un membre (journal client).
router.get('/members/:userId/notes', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await memberNotesService.list(req.membership!.clubId, asString(req.params.userId))); } catch (e) { handleError(e, res, next); }
});
router.post('/members/:userId/notes', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.status(201).json(await memberNotesService.add(req.membership!.clubId, asString(req.params.userId), req.user!.id, asString(req.body.body))); } catch (e) { handleError(e, res, next); }
});
router.delete('/members/:userId/notes/:noteId', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { await memberNotesService.remove(req.membership!.clubId, asString(req.params.userId), asString(req.params.noteId)); res.json({ ok: true }); } catch (e) { handleError(e, res, next); }
});

// Drapeau « à surveiller » d'un membre (clé userId, depuis la fiche).
router.patch('/members/:userId/watch', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    if (typeof req.body.watch !== 'boolean') return void res.status(400).json({ error: 'watch (boolean) requis' });
    res.json(await clubService.setMemberWatch(req.membership!.clubId, asString(req.params.userId), req.body.watch));
  } catch (e) { handleError(e, res, next); }
});

// Rôle back-office (staff) d'un membre — réservé OWNER/ADMIN (un STAFF ne gère pas ses pairs).
// body { role: 'ADMIN' | 'STAFF' | null } — null révoque ; `role` absent = 400 (pas de révocation implicite).
router.patch('/members/:userId/staff-role', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await clubService.setMemberStaffRole(req.membership!.clubId, req.user!.id, asString(req.params.userId), req.body?.role));
  } catch (e) { handleError(e, res, next); }
});

// Statut « coach » d'un membre (table coaches, userId lié) — réservé OWNER/ADMIN, même
// périmètre que le rôle staff. body { isCoach: boolean }.
router.patch('/members/:userId/coach', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    if (typeof req.body?.isCoach !== 'boolean') return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    res.json(await coachService.setMemberCoach(req.membership!.clubId, asString(req.params.userId), req.body.isCoach));
  } catch (e) { handleError(e, res, next); }
});

// Facette « juge-arbitre » d'un membre — réservé OWNER/ADMIN, même périmètre que le rôle staff :
// la facette ouvre l'espace arbitrage des tournois qu'on lui assigne, un STAFF ne se l'octroie pas seul.
// Être J/A ne donne pour autant aucun droit sur le club (pas de garde self/owner côté service).
router.patch('/members/:userId/referee', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    if (typeof req.body?.isReferee !== 'boolean') return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    res.json(await clubService.setMemberReferee(req.membership!.clubId, asString(req.params.userId), req.body.isReferee));
  } catch (e) { handleError(e, res, next); }
});

// Facette « organisateur d'events » — réservé OWNER/ADMIN, même périmètre que la facette J/A :
// elle rend désignable sur un event, et fait entrer dans le groupe de chat de cet event.
router.patch('/members/:userId/organizer', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    if (typeof req.body?.isOrganizer !== 'boolean') return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    res.json(await clubService.setMemberOrganizer(req.membership!.clubId, asString(req.params.userId), req.body.isOrganizer));
  } catch (e) { handleError(e, res, next); }
});


export default router;
