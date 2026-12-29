import { Router, Response, NextFunction } from 'express';
import { PlatformService } from '../services/platform/platform.service';
import { PlatformStatsService } from '../services/platform/platformStats.service';
import { SportCatalogService } from '../services/club/sport-catalog.service';
import { ModerationService } from '../services/chat/moderation.service';
import { ImpersonationService } from '../services/platform/impersonation.service';
import { ProspectService } from '../services/prospect/prospect.service';
import { CampaignService } from '../services/prospect/campaign.service';
import { ProspectDemoService } from '../services/prospectDemo/prospectDemo.service';
import { accentFromLogo } from '../services/prospectDemo/accentFromLogo';
import { resetDemoClub } from '../services/prospectDemo/reset';
import { demoPasswordsFromEnv } from '../services/prospectDemo/passwords';
import { isDemoSlug } from '../services/prospectDemo/markers';
import { processClubLogo } from '../services/club/clubLogo';
import { LOGOS_DIR, ensureUploadDirs, logoUpload } from '../utils/uploads';
import { prisma } from '../db/prisma';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { AuthRequest, requestToken } from '../middleware/auth';
import { issueSession, setRestoreCookie } from '../utils/sessionCookie';
import { FftRankingService } from '../services/fftRanking/fftRanking.service';
import { FftAutoFetch } from '../services/fftRanking/autoFetch';
import { PLATFORM_ERROR_STATUS } from '../errors/statusTables/platform';
import { routeErrorHandler } from '../errors/routeErrorHandler';

const router = Router();
const platform = new PlatformService();
const platformStats = new PlatformStatsService();
const sportCatalog = new SportCatalogService();
const moderationService = new ModerationService();
const impersonationService = new ImpersonationService();
const prospects = new ProspectService();
const campaign = new CampaignService();
const prospectDemo = new ProspectDemoService();
const fftRanking = new FftRankingService();


function asString(v: unknown): string {
  if (typeof v === 'string') return v;
  if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
  return '';
}

const handleError = routeErrorHandler(PLATFORM_ERROR_STATUS);

// Toutes ces routes sont déjà derrière authMiddleware + requireSuperAdmin (montage app.ts).
router.get('/stats', async (_req, res, next) => {
  try { res.json(await platform.getStats()); } catch (err) { handleError(err, res, next); }
});

router.get('/clubs', async (_req, res, next) => {
  try { res.json(await platform.listClubs()); } catch (err) { handleError(err, res, next); }
});

// Stats plateforme (croissance + activité par club) et facturation (MRR + CA encaissé).
router.get('/stats/usage', async (_req, res, next) => {
  try { res.json(await platformStats.usageStats()); } catch (err) { handleError(err, res, next); }
});

// Fiche club détaillée (drill-down superadmin). Déclarée après les routes /clubs/* fixes.
router.get('/clubs/:id', async (req, res, next) => {
  try { res.json(await platform.getClubDetail(req.params.id)); }
  catch (err) { handleError(err, res, next); }
});

// Recomptage immédiat des membres actifs — débloque un club créé le jour même (le cron
// nocturne ne passe qu'à 04h, cf. audit superadmin §2.1).
router.post('/clubs/:id/billing/recount', async (req, res, next) => {
  try { res.json(await platform.recountActiveMembers(req.params.id)); }
  catch (err) { handleError(err, res, next); }
});

router.patch('/clubs/:id', async (req, res, next) => {
  try { res.json(await platform.setClubStatus(req.params.id, req.body?.status)); }
  catch (err) { handleError(err, res, next); }
});

// Changement d'alias (slug / sous-domaine) d'un club. L'ancien slug devient un alias permanent.
router.post('/clubs/:id/slug', async (req, res, next) => {
  try { res.json(await platform.changeClubSlug(req.params.id, req.body?.slug)); }
  catch (err) { handleError(err, res, next); }
});

router.post('/clubs', async (req, res, next) => {
  try { res.status(201).json(await platform.createClubWithOwner(req.body)); }
  catch (err) { handleError(err, res, next); }
});

// Le compte derrière une adresse, s'il existe — sert à VÉRIFIER l'identité du futur gérant
// avant de cocher le rattachement (`owner.attachExisting`). Sans ce contrôle, une faute de
// frappe donnerait le club à un homonyme.
router.get('/users/lookup', async (req, res, next) => {
  try { res.json(await platform.findOwnerCandidate(asString(req.query.email))); }
  catch (err) { handleError(err, res, next); }
});

router.get('/clubs/:id/impersonation-targets', async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    res.json({ items: await impersonationService.searchTargets(req.params.id, q) });
  } catch (err) { handleError(err, res, next); }
});

// Démarre une session d'emprunt d'identité (diagnostic support). req.user est le
// super-admin appelant (garde requireSuperAdmin déjà posée au montage du routeur).
router.post('/clubs/:id/impersonate', async (req: AuthRequest, res, next) => {
  try {
    const result = await impersonationService.start(
      req.user!.id, asString(req.params.id), req.body?.targetUserId, req.body?.reason, new Date(),
    );
    // Le navigateur passe sur l'identité empruntée ; le jeton super-admin réel attend dans
    // `pv_restore` (HttpOnly) au lieu du sessionStorage de la page. Même durée que l'emprunt.
    const ttlMs = Math.max(0, new Date(result.session.expiresAt).getTime() - Date.now());
    setRestoreCookie(req, res, requestToken(req)!, ttlMs);
    issueSession(req, res, result.token, ttlMs);
    res.json(result);
  } catch (err) { handleError(err, res, next); }
});

router.get('/sports', async (_req, res, next) => {
  try { res.json(await sportCatalog.listSports()); }
  catch (err) { handleError(err, res, next); }
});

router.post('/sports', async (req, res, next) => {
  try { res.status(201).json(await sportCatalog.createSport(req.body)); }
  catch (err) { handleError(err, res, next); }
});

router.patch('/sports/:id', async (req, res, next) => {
  try { res.json(await sportCatalog.updateSport(req.params.id, req.body)); }
  catch (err) { handleError(err, res, next); }
});

router.delete('/sports/:id', async (req, res, next) => {
  try { res.json(await sportCatalog.deleteSport(req.params.id)); }
  catch (err) { handleError(err, res, next); }
});

// --- Modération (signalements de messagerie privée — jamais le chat de partie, réservé au staff club) ---

router.get('/moderation/reports', async (req, res, next) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const items = await moderationService.listPlatformReports({ status });
    res.json({ items });
  } catch (err) { handleError(err, res, next); }
});

router.post('/moderation/reports/:reportId/resolve', async (req: AuthRequest, res, next) => {
  try {
    const action = (req.body as { action?: unknown })?.action;
    if (action !== 'DELETE' && action !== 'REJECT') return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    res.json(await moderationService.resolvePlatformReport(asString(req.params.reportId), req.user!.id, action));
  } catch (err) { handleError(err, res, next); }
});

router.get('/moderation/reports/:id/image', async (req, res) => {
  try {
    const { absPath, mime } = await moderationService.platformReportImagePath(asString(req.params.id));
    res.sendFile(absPath, { dotfiles: 'allow', headers: { 'Content-Type': mime, 'Cache-Control': 'private, max-age=60' } });
  } catch { res.status(404).end(); }
});

// --- Prospection (campagne d'ouverture) — hors produit, super-admin seulement ---
router.get('/prospects', async (_req, res, next) => {
  try {
    const [items, overview] = await Promise.all([prospects.list(), campaign.overview()]);
    res.json({ items, ...overview });
  } catch (err) { handleError(err, res, next); }
});

router.post('/prospects/import', async (req, res, next) => {
  try {
    const body = req.body as { source?: unknown; rows?: unknown };
    const rows = Array.isArray(body.rows) ? body.rows : [];
    if (!rows.length) throw new Error('VALIDATION_ERROR');
    res.json(await prospects.importRows(rows as never, asString(body.source) || 'import'));
  } catch (err) { handleError(err, res, next); }
});

/**
 * Envoi d'un lot, à la demande — le geste explicite, à côté de la cadence automatique
 * (`jobs/prospectCampaign.job.ts`). ⚠️ Il passe outre la PAUSE de la cadence : `running`
 * n'arme que le cron. Il ne passe jamais outre la suspension pour rejets en série.
 * ⚠️ Sans `count`, on envoie UN mail — jamais le lot entier par défaut.
 */
router.post('/prospects/send', async (req, res, next) => {
  try {
    const count = Number((req.body as { count?: unknown })?.count ?? 1);
    res.json(await campaign.sendMany(count));
  } catch (err) { next(err as Error); }
});

/**
 * Envoi CIBLÉ à un prospect précis — le geste chirurgical qui complète le lot ci-dessus (qui
 * suit toujours la file). ⚠️ Mêmes garde-fous que le lot : « ciblé » veut dire choisir la
 * CIBLE, jamais contourner ce qui protège la réputation d'expédition.
 */
router.post('/prospects/:id/send', async (req, res, next) => {
  try {
    const kind = asString((req.body as { kind?: unknown }).kind);
    if (kind !== 'FIRST' && kind !== 'FOLLOW_UP') throw new Error('VALIDATION_ERROR');
    res.json({ outcome: await campaign.sendTo(req.params.id, kind) });
  } catch (err) { handleError(err, res, next); }
});

/**
 * Les deux lettres de ce prospect, telles qu'elles partiraient maintenant : pour les relire
 * avant d'envoyer, et pour savoir ce qu'un club a reçu.
 *
 * ⚠️ Les DEUX en un appel : la modale bascule d'un onglet à l'autre sans rappeler le serveur.
 * ⚠️ Lecture pure — aucun envoi, aucun quota consommé (cf. `previewFor`).
 */
router.get('/prospects/:id/mails', async (req, res, next) => {
  try {
    res.json(await campaign.previewFor(req.params.id));
  } catch (err) { handleError(err, res, next); }
});

router.post('/prospects/campaign', async (req, res, next) => {
  try {
    const action = asString((req.body as { action?: unknown }).action);
    if (action === 'start') { res.json(await campaign.start()); return; }
    if (action === 'pause') { res.json(await campaign.pause()); return; }
    throw new Error('VALIDATION_ERROR');
  } catch (err) { handleError(err, res, next); }
});

router.patch('/prospects/:id', async (req, res, next) => {
  try {
    const body = req.body as Record<string, unknown>;
    const letter = asString(body.letter);
    if (letter) {
      if (letter !== 'OPENING' && letter !== 'LONG') throw new Error('VALIDATION_ERROR');
      res.json(await prospects.setLetter(req.params.id, letter));
      return;
    }
    const status = asString(body.status);
    if (status) {
      if (!['TO_SEND', 'REPLIED', 'EXCLUDED'].includes(status)) throw new Error('VALIDATION_ERROR');
      res.json(await prospects.setStatus(req.params.id, status as never));
      return;
    }
    // ⚠️ Liste blanche ÉLARGIE, garde CONSERVÉE : un champ hors liste reste un 400. Un PATCH
    // Prisma répond 200 sans rien écrire sur un champ inconnu, donc un renommage non
    // répercuté côté client passerait inaperçu (cf. l'écart connu des plans d'abonnement).
    const CARD_FIELDS = ['contactName', 'contactPhone', 'callbackAt', 'note'] as const;
    const card: Record<string, unknown> = {};
    for (const k of CARD_FIELDS) {
      const v = body[k];
      if (v === undefined) continue;
      if (v !== null && typeof v !== 'string') throw new Error('VALIDATION_ERROR');
      card[k] = v;
    }
    if (Object.keys(card).length) { res.json(await prospects.setCard(req.params.id, card)); return; }
    throw new Error('VALIDATION_ERROR');
  } catch (err) { handleError(err, res, next); }
});

// --- Démonstration préparée à l'enseigne d'un prospect -----------------------

/**
 * Monte la démonstration.
 *
 * ⚠️ Le mot de passe des comptes fictifs vient de l'ENVIRONNEMENT, jamais du corps de la
 * requête : ces comptes vivent dans la base de production, et un mot de passe choisi dans un
 * formulaire finirait par être faible, réutilisé, ou visible dans un journal.
 */
router.post('/prospects/:id/demo', async (req, res, next) => {
  try {
    const password = process.env.DEMO_PASSWORD || '';
    if (password.length < 12) throw new Error('DEMO_PASSWORD_MISSING');
    res.json(await prospectDemo.prepare(req.params.id, req.body, password));
  } catch (err) { handleError(err, res, next); }
});

router.delete('/prospects/:id/demo', async (req, res, next) => {
  try {
    await prospectDemo.remove(req.params.id);
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

/**
 * Logo d'un club, côté super-admin.
 *
 * Même traitement que `POST /api/admin/club-logo` — dont il ne peut PAS se servir : cette
 * route-là exige `requireClubMember('ADMIN')`, et le super-admin n'est membre d'aucun club.
 *
 * Rend aussi une teinte d'accent PROPOSÉE : elle n'est pas appliquée ici. C'est le formulaire
 * qui la propose et l'opérateur qui décide — deviner la couleur d'un club n'est jamais sûr.
 */
router.post('/clubs/:id/logo', (req, res, next) => {
  logoUpload.single('logo')(req, res, async (err: unknown) => {
    try {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          return void res.status(400).json({ error: 'Image trop lourde (2 Mo max)' });
        }
        return next(err as Error);
      }
      const file = req.file;
      if (!file) return void res.status(400).json({ error: 'Aucun fichier reçu' });

      let processed;
      try { processed = await processClubLogo(file.buffer, 'icon'); }
      catch { return void res.status(400).json({ error: 'Format d’image non supporté (JPEG, PNG ou WebP)' }); }

      const filename = `${req.params.id}-icon-${Date.now()}.png`;
      ensureUploadDirs();
      await fs.promises.writeFile(path.join(LOGOS_DIR, filename), processed.png);
      const logoUrl = `/uploads/logos/${filename}`;
      await prisma.club.update({ where: { id: req.params.id }, data: { logoUrl } });

      res.json({ logoUrl, suggestedAccent: await accentFromLogo(file.buffer) });
    } catch (e) { handleError(e, res, next); }
  });
});

router.post('/prospects/:id/demo/convert', async (req, res, next) => {
  try {
    const email = asString((req.body as { ownerEmail?: unknown })?.ownerEmail);
    if (!email) throw new Error('VALIDATION_ERROR');
    res.json(await prospectDemo.convert(req.params.id, email));
  } catch (err) { handleError(err, res, next); }
});

/**
 * Remet un club de démonstration à neuf.
 *
 * ⚠️ Clé par SLUG et non par prospect : le club vitrine `demo` n'appartient à aucun prospect,
 * et c'est le plus visité de tous.
 *
 * ⚠️ La garde `isDemoSlug` est ICI, pas dans l'écran : la remise à neuf efface des réservations
 * et recrée un décor complet — lancée sur un vrai club, elle est irréparable.
 */
router.post('/demo-clubs/:slug/reset', async (req, res, next) => {
  try {
    const club = await prisma.club.findUnique({
      where: { slug: asString(req.params.slug) },
      select: { id: true, slug: true },
    });
    if (!club) throw new Error('CLUB_NOT_FOUND');
    if (!isDemoSlug(club.slug)) throw new Error('NOT_A_DEMO_CLUB');

    await resetDemoClub(prisma, club.id, demoPasswordsFromEnv());
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

// ── Classement FFT (spec 2026-09-29) ─────────────────────────────────────────────────
router.get('/fft-rankings/status', async (_req, res, next) => {
  try { res.json(await fftRanking.status()); } catch (err) { handleError(err, res, next); }
});

router.post('/fft-rankings/fetch', async (_req, res, next) => {
  try { res.json(await new FftAutoFetch().run(new Date(), { force: true })); } catch (err) { handleError(err, res, next); }
});

router.post('/fft-rankings/imports', async (req: AuthRequest, res, next) => {
  try {
    const b = req.body ?? {};
    res.status(201).json(await fftRanking.beginImport({
      month: asString(b.month), sex: b.sex, total: Number(b.total),
      exportedAt: b.exportedAt ? asString(b.exportedAt) : null,
      sourceLabel: asString(b.sourceLabel) || 'import manuel', byUserId: req.user!.id,
    }));
  } catch (err) { handleError(err, res, next); }
});

router.post('/fft-rankings/imports/:id/rows', async (req, res, next) => {
  try { res.json(await fftRanking.appendRows(asString(req.params.id), req.body?.rows)); } catch (err) { handleError(err, res, next); }
});

router.post('/fft-rankings/imports/:id/complete', async (req, res, next) => {
  try { res.json(await fftRanking.completeImport(asString(req.params.id))); } catch (err) { handleError(err, res, next); }
});

export default router;
