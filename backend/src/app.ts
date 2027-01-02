import 'dotenv/config';
import cluster from 'node:cluster';
import * as Sentry from '@sentry/node';
import { initSentry } from './observability/sentry';
import { reportError } from './observability/reportError';
import { errorHandler } from './observability/errorHandler';
import express, { Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import authRouter from './routes/auth';
import meRouter from './routes/me';
import sportsRouter from './routes/sports';
import clubsRouter from './routes/clubs';
import adminRouter from './routes/admin';
import resourcesRouter from './routes/resources';
import reservationsRouter from './routes/reservations';
import matchesRouter from './routes/matches';
import playersRouter from './routes/players';
import openMatchesRouter from './routes/openMatches';
import tournamentsRouter from './routes/tournaments';
import eventsRouter from './routes/events';
import lessonsRouter from './routes/lessons';
import platformRouter from './routes/platform';
import impersonationRouter from './routes/impersonation';
import notificationsRouter from './routes/notifications';
import { meMessagingRouter, conversationsRouter } from './routes/conversations';
import { inboxRouter } from './routes/inbox';
import pushRouter from './routes/push';
import unsubscribeRouter from './routes/unsubscribe';
import inviteRouter from './routes/invite';
import contactRouter from './routes/contact';
import supportAttachmentsRouter from './routes/supportAttachments';
import { authMiddleware } from './middleware/auth';
import { requireSuperAdmin } from './middleware/requireSuperAdmin';
import { rootDomains } from './utils/rootDomains';
import { tlsDomainAllowed } from './utils/tlsDomain';
import { csrfOrigin } from './middleware/csrfOrigin';
import { waitlistRouter, adminWaitlistRouter } from './routes/waitlist';
import { startCleanupJob } from './jobs/cleanup.job';
import { startReminderJob } from './jobs/reminders.job';
import { startClubJanitorJob } from './jobs/clubJanitor.job';
import { startPlatformFeeInvoiceJob } from './jobs/platformFeeInvoice.job';
import { startProspectCampaignJob } from './jobs/prospectCampaign.job';
import { startDemoResetJob } from './jobs/demoReset.job';
import { startFftRankingJob } from './jobs/fftRanking.job';
import fftRankingRouter from './routes/fftRanking';
import mePadelRouter from './routes/mePadel';
import { prisma } from './db/prisma';
import { redis } from './redis/client';
import { startBus } from './redis/bus';
import { nombreDeWorkers } from './utils/workers';
import { UPLOADS_DIR, ensureUploadDirs } from './utils/uploads';
import stripeWebhooksRouter from './routes/stripe-webhooks';

// Observabilité : à initialiser AVANT toute construction d'app. No-op sans GLITCHTIP_DSN.
initSentry();

const app = express();

// Derrière un seul proxy inverse (Caddy) : req.ip = vraie IP client (dernier saut de
// X-Forwarded-For), résistant au spoofing. Indispensable au rate limiting par IP.
app.set('trust proxy', 1);

// En-têtes de sécurité HTTP de base (HSTS/nosniff/frameguard/referrer…). Caddy pose déjà
// les mêmes en prod (Caddyfile § security_headers) — ce filet couvre le dev (backend servi
// nu sur :3001, sans Caddy devant) et tout accès direct au backend en prod. `crossOriginResourcePolicy`
// est desserré en 'cross-origin' : l'API sert des images consommées cross-origin par le
// frontend (avatars, logos, icônes PWA, cartes OG de partage) sur d'AUTRES domaines/sous-domaines
// (palova.fr, *.palova.fr, palova.app, *.palova.app) — le défaut 'same-origin' de helmet
// casserait leur chargement dans le navigateur.
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));

// Domaines racines acceptés (multi-domaines, ex. "palova.fr,palova.app"). Repli
// rétro-compat sur l'ancienne variable singulière, puis localhost (dev).
// (source unique : utils/rootDomains.ts)
app.use(cors({
  origin(origin, cb) {
    if (!origin) return cb(null, true); // outils non-navigateur / same-origin
    try {
      const host = new URL(origin).hostname;
      const roots = rootDomains();
      if (roots.some((r) => host === r || host.endsWith(`.${r}`))) return cb(null, true);
    } catch { /* origine illisible */ }
    cb(null, false);
  },
}));
// Stripe webhooks — raw body requis pour la vérification de signature
app.use('/api/stripe/webhooks', express.raw({ type: 'application/json' }), stripeWebhooksRouter);
// Webhook Stripe Billing plateforme (abonnements SaaS des clubs) — hors /api/platform,
// qui est monté derrière authMiddleware + requireSuperAdmin.

app.use(express.json());
// Une écriture authentifiée par COOKIE doit venir d'une page Palova (cf. csrfOrigin).
app.use(csrfOrigin);

// Fichiers uploadés (avatars). Cache long : les noms de fichiers sont horodatés.
ensureUploadDirs();
app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '365d', immutable: true }));

app.use('/api/unsubscribe',   unsubscribeRouter);
// Campagne de prospection — publiques comme /api/unsubscribe : un prospect n'a pas de compte.
app.use('/api/invite',        inviteRouter);
// Formulaire public de contact — monté AVANT les routeurs authentifiés, comme /api/unsubscribe :
// un prospect n'a pas de compte. Ses gardes sont dans la route (limite par IP + pot de miel).
app.use('/api/contact',       contactRouter);
app.use('/api/support/attachments', supportAttachmentsRouter);
app.use('/api/auth',          authRouter);
app.use('/api/me/padel',      mePadelRouter);
app.use('/api/me',            meRouter);
app.use('/api/me',            notificationsRouter);
app.use('/api/me',            meMessagingRouter);
app.use('/api/me',            inboxRouter);
app.use('/api/conversations', conversationsRouter);
app.use('/api/sports',        sportsRouter);
app.use('/api/push',          pushRouter);
app.use('/api/resources',     resourcesRouter);
app.use('/api/reservations',  reservationsRouter);
app.use('/api/matches',       matchesRouter);
app.use('/api/players',       playersRouter);
app.use('/api/fft-ranking',   fftRankingRouter);
app.use('/api/open-matches',  openMatchesRouter);
app.use('/api/tournaments',   tournamentsRouter);
app.use('/api/events',        eventsRouter);
app.use('/api/lessons',       lessonsRouter);
app.use('/api/platform', authMiddleware, requireSuperAdmin, platformRouter);
app.use('/api/impersonation', authMiddleware, impersonationRouter);
// Admin scopé par club — monté AVANT /api/clubs (plus spécifique).
app.use('/api/clubs/:slug/waitlist', waitlistRouter);
app.use('/api/clubs/:clubId/admin/waitlist', adminWaitlistRouter);
app.use('/api/clubs/:clubId/admin', adminRouter);
app.use('/api/clubs',         clubsRouter);

// Santé PROFONDE : vérifie réellement Postgres et Redis (un /health « ok » en dur
// pouvait être vert base morte). 503 si une dépendance critique est injoignable.
app.get('/health', async (_req: Request, res: Response) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    await redis.ping();
    res.json({ status: 'ok' });
  } catch (err) {
    res.status(503).json({ status: 'degraded', error: (err as Error).message });
  }
});

// Validation des certificats TLS « à la demande » de Caddy (sous-domaines clubs en prod).
// Caddy appelle GET /internal/tls-check?domain=<host> ; on n'autorise que nos domaines
// racines (palova.fr, palova.app, …) et les sous-domaines de clubs existants.
app.get('/internal/tls-check', async (req: Request, res: Response) => {
  try {
    const ok = await tlsDomainAllowed(String(req.query.domain || '').toLowerCase());
    res.sendStatus(ok ? 200 : 403);
  } catch { res.sendStatus(503); } // base injoignable : Caddy redemandera
});

app.use(errorHandler);

const PORT = parseInt(process.env.PORT || '3001', 10);

// Plusieurs process pour servir les requêtes : DÉSACTIVÉ par défaut (`WORKERS` absent = 1).
// Tout ce qu'il faut pour les supporter est en place — bus temps réel entre instances,
// présence SSE partagée, verrou des tâches planifiées — il ne reste que ce réglage à poser.
// ⚠️ Ne l'ouvrir qu'après une mesure qui le justifie : sur 2 vCPU le gain attendu est de
// ~30 % (Postgres et Caddy occupent déjà 0,6 cœur), cf. loadtest/RESULTATS-2026-08-06.md.
const WORKERS = nombreDeWorkers();

if (require.main === module && WORKERS > 1 && cluster.isPrimary) {
  console.log(`[cluster] ${WORKERS} workers`);
  for (let i = 0; i < WORKERS; i++) cluster.fork();
  // Un worker qui meurt est remplacé : sinon la capacité fond au fil des incidents, en silence.
  cluster.on('exit', (worker, code, signal) => {
    console.error(`[cluster] worker ${worker.process.pid} arrêté (${signal || code}) — relance`);
    cluster.fork();
  });
} else if (require.main === module) {
  // Filet de sécurité process (le serveur héberge aussi les crons + les flux SSE) :
  // une promesse rejetée non gérée ne doit pas tuer le process en silence, et une
  // exception non capturée doit le faire sortir proprement (redémarrage Docker).
  process.on('unhandledRejection', (reason) => {
    reportError(reason, { source: 'unhandledRejection' });
  });
  process.on('uncaughtException', (err) => {
    reportError(err, { source: 'uncaughtException' });
    // Laisse à GlitchTip une chance de recevoir l'événement avant l'arrêt (best-effort ;
    // Sentry.close résout immédiatement si le SDK n'est pas initialisé).
    void Sentry.close(2000).finally(() => process.exit(1));
  });

  Promise.all([prisma.$connect(), redis.connect()])
    .then(() => {
      app.listen(PORT, () => {
        console.log(`Backend démarré sur http://localhost:${PORT}`);
        // Bus inter-instances (SSE + invalidation des caches process-local). Sans effet tant
        // qu'il n'y a qu'un process ; c'est ce qui rendra un 2ᵉ worker possible.
        void startBus()
          .then(() => console.log('[bus] Abonnement temps réel ouvert'))
          // Jamais bloquant : sans bus, cette instance sert ses propres clients comme avant.
          .catch((e) => { console.error('[bus]', (e as Error).message); reportError(e, { source: 'startBus' }); });
        startCleanupJob();
        startReminderJob();
        // Abonnement club Palova supprimé le 2026-11-28 (Palova gratuit pour les clubs) :
        // plus de job de facturation ni de webhook /api/billing. Tables conservées, vides.
        startClubJanitorJob();
        startPlatformFeeInvoiceJob();
        startProspectCampaignJob();
        startDemoResetJob();
        startFftRankingJob();
      });
    })
    .catch(console.error);
}

export default app;

