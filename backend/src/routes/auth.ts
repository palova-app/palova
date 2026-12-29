import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { Prisma } from '@prisma/client';
import { prisma } from '../db/prisma';
import { generateCode } from '../utils/code';
import { sendVerificationEmail, sendPasswordResetEmail, emailDevMode } from '../email/mailer';
import { rateLimit } from '../middleware/rateLimit';
import { invalidateAuthIdentity } from '../middleware/authCache';
import { signToken, signDemoViewToken, DEMO_VIEW_TTL_MS } from '../utils/token';
import { demoViewAccess } from '../services/prospectDemo/demoView';
import {
  issueSession, clearSessionCookies, clearRestoreCookie, cookieNames, readCookie,
} from '../utils/sessionCookie';
import { authMiddleware, requestToken, verifyStreamToken, AuthRequest } from '../middleware/auth';
import { requireSuperAdmin } from '../middleware/requireSuperAdmin';
import { createBridgeCode, consumeBridgeCode } from '../utils/devBridge';
import { LEGAL_VERSIONS } from '../content/legalVersions';
import { ClubService } from '../services/club/club.service';

const router = Router();
const clubService = new ClubService();

// Limites anti-brute-force / anti-abus (fenêtre fixe, cf. assertRateLimit).
// Généreuses pour un humain, serrées pour un bot. Le contrôle par IP freine le spray
// (beaucoup de comptes depuis une IP), le contrôle par email le brute-force ciblé.
const MIN = 60;

const CODE_TTL_MS = 15 * 60 * 1000;        // validité du code : 15 min
const MAX_ATTEMPTS = 5;                     // essais max avant de devoir renvoyer un code
const RESEND_COOLDOWN_MS = 60 * 1000;       // délai mini entre deux envois

interface BasicUser { id: string; email: string; firstName: string; lastName: string; isSuperAdmin: boolean; }

function publicUser(u: BasicUser) {
  return { id: u.id, email: u.email, firstName: u.firstName, lastName: u.lastName, isSuperAdmin: u.isSuperAdmin };
}

// Génère + stocke (hashé) + envoie un nouveau code pour un utilisateur. Renvoie le code en clair (pour le mode dev).
async function issueCode(userId: string, email: string): Promise<string> {
  const code = generateCode();
  const codeHash = await bcrypt.hash(code, 10);
  const expiresAt = new Date(Date.now() + CODE_TTL_MS);
  await prisma.emailVerification.upsert({
    where: { userId },
    create: { userId, codeHash, expiresAt, attempts: 0, lastSentAt: new Date() },
    update: { codeHash, expiresAt, attempts: 0, lastSentAt: new Date() },
  });
  await sendVerificationEmail(email, code);
  return code;
}

// Idem pour la réinitialisation de mot de passe (table dédiée + email dédié).
async function issueResetCode(userId: string, email: string): Promise<string> {
  const code = generateCode();
  const codeHash = await bcrypt.hash(code, 10);
  const expiresAt = new Date(Date.now() + CODE_TTL_MS);
  await prisma.passwordReset.upsert({
    where: { userId },
    create: { userId, codeHash, expiresAt, attempts: 0, lastSentAt: new Date() },
    update: { codeHash, expiresAt, attempts: 0, lastSentAt: new Date() },
  });
  await sendPasswordResetEmail(email, code);
  return code;
}

router.post('/login', rateLimit(
  { bucket: 'login', by: 'ip', max: 20, windowSec: MIN },
  { bucket: 'login', by: 'email', max: 8, windowSec: MIN },
), async (req: Request, res: Response): Promise<void> => {
  const { email, password } = req.body;
  if (!email || !password) {
    res.status(400).json({ error: 'Email et mot de passe requis' });
    return;
  }

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !(await bcrypt.compare(password, user.password))) {
    res.status(401).json({ error: 'Identifiants invalides' });
    return;
  }
  if (user.deletedAt) {
    res.status(401).json({ error: 'Identifiants invalides' });
    return;
  }
  if (!user.emailVerified) {
    res.status(403).json({ error: 'EMAIL_NOT_VERIFIED', email: user.email });
    return;
  }

  // Les clubs gérés voyagent dans la réponse de connexion : `finishAuth` (frontend) route
  // vers /admin ou l'accueil selon ce champ, et n'a donc plus à repasser par /me/clubs.
  const token = signToken(user);
  issueSession(req, res, token);
  res.json({ token, user: publicUser(user), memberships: await clubService.listManagedClubs(user.id) });
});

router.post('/register', rateLimit(
  { bucket: 'register', by: 'ip', max: 10, windowSec: MIN },
  { bucket: 'register', by: 'email', max: 5, windowSec: MIN },
), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { email, password, firstName, lastName, phone, preferredSportId, acceptTerms, playingSide } = req.body;
    if (!email || !password || !firstName || !lastName) {
      res.status(400).json({ error: 'email, password, firstName, lastName requis' });
      return;
    }
    if (typeof password !== 'string' || password.length < 8) {
      res.status(400).json({ error: 'Mot de passe trop court (8 caractères minimum)' });
      return;
    }
    // Preuve d'acceptation obligatoire (spec conformité légale) — la case du formulaire.
    if (acceptTerms !== true) {
      res.status(400).json({ error: 'CGU_NOT_ACCEPTED' });
      return;
    }

    // Côté de jeu déclaré (padel). Facultatif côté API : le formulaire ne le propose que dans un
    // contexte padel, et un club de tennis doit pouvoir inscrire sans lui. Une valeur INCONNUE
    // est refusée, elle : mieux vaut une 400 qu'un côté silencieusement perdu.
    const PLAYING_SIDES = ['LEFT', 'RIGHT', 'BOTH'];
    if (playingSide !== undefined && playingSide !== null && !PLAYING_SIDES.includes(playingSide)) {
      res.status(400).json({ error: 'playingSide invalide' });
      return;
    }
    const validPlayingSide = (playingSide ?? null) as 'LEFT' | 'RIGHT' | 'BOTH' | null;

    // Validation optionnelle du sport préféré : un id invalide ou non publié est ignoré (non bloquant).
    let validPreferredSportId: string | null = null;
    if (typeof preferredSportId === 'string' && preferredSportId) {
      const sport = await prisma.sport.findUnique({ where: { id: preferredSportId }, select: { id: true, published: true } });
      if (sport && sport.published) validPreferredSportId = sport.id;
    }

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing?.emailVerified) {
      res.status(409).json({ error: 'Cet email est déjà utilisé' });
      return;
    }

    const hashed = await bcrypt.hash(password, 10);
    // Compte + preuve d'acceptation posés dans UNE transaction : si legalAcceptance.createMany
    // échoue après l'écriture du compte (coupure DB…), il ne doit jamais rester un compte
    // persisté sans trace de consentement — exactement ce que cette fonctionnalité garantit.
    const user = await prisma.$transaction(async (tx) => {
      // Compte non vérifié recréé/mis à jour : on autorise à reprendre l'inscription tant que l'email n'est pas validé.
      const u = existing
        // ⚠️ Le côté est écrit sur les DEUX branches : une reprise d'inscription (compte non
        // vérifié) repose la question au joueur, sa réponse ne doit pas se perdre. Mais on
        // n'écrit RIEN quand elle n'est pas posée : reprendre depuis un club sans padel
        // effacerait sinon un côté déjà déclaré.
        ? await tx.user.update({ where: { id: existing.id }, data: { password: hashed, firstName, lastName, phone: phone || null, ...(validPlayingSide ? { playingSide: validPlayingSide } : {}) } })
        : await tx.user.create({ data: { email, password: hashed, firstName, lastName, phone: phone || null, preferredSportId: validPreferredSportId, playingSide: validPlayingSide } });

      // Trace d'acceptation insert-only (CGU + politique de confidentialité). Une reprise
      // d'inscription (compte non vérifié) ré-écrit des lignes : historique, pas doublon.
      await tx.legalAcceptance.createMany({
        data: (['CGU', 'PRIVACY'] as const).map((document) => ({
          userId: u.id, document, version: LEGAL_VERSIONS[document], context: 'register',
        })),
      });

      return u;
    });

    const code = await issueCode(user.id, email);
    res.status(201).json({ pendingVerification: true, email, ...(emailDevMode ? { devCode: code } : {}) });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      res.status(409).json({ error: 'Cet email est déjà utilisé' });
      return;
    }
    next(err);
  }
});

router.post('/verify-email', rateLimit(
  { bucket: 'verify', by: 'ip', max: 20, windowSec: MIN },
), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { email, code } = req.body;
    if (!email || !code) {
      res.status(400).json({ error: 'email et code requis' });
      return;
    }
    const user = await prisma.user.findUnique({ where: { email }, include: { emailVerification: true } });
    if (!user) {
      res.status(400).json({ error: 'CODE_INVALID' });
      return;
    }
    if (user.emailVerified) {
      const token = signToken(user);
      issueSession(req, res, token);
      res.json({ token, user: publicUser(user), memberships: await clubService.listManagedClubs(user.id) });
      return;
    }
    const v = user.emailVerification;
    if (!v || v.expiresAt.getTime() < Date.now()) {
      res.status(410).json({ error: 'CODE_EXPIRED' });
      return;
    }
    if (v.attempts >= MAX_ATTEMPTS) {
      res.status(429).json({ error: 'TOO_MANY_ATTEMPTS' });
      return;
    }
    const ok = await bcrypt.compare(String(code), v.codeHash);
    if (!ok) {
      await prisma.emailVerification.update({ where: { userId: user.id }, data: { attempts: { increment: 1 } } });
      res.status(400).json({ error: 'CODE_INVALID' });
      return;
    }
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { emailVerified: true } }),
      prisma.emailVerification.delete({ where: { userId: user.id } }),
    ]);
    const token = signToken(user);
    issueSession(req, res, token);
    res.json({ token, user: publicUser(user), memberships: await clubService.listManagedClubs(user.id) });
  } catch (err) {
    next(err);
  }
});

router.post('/resend-code', rateLimit(
  { bucket: 'resend', by: 'ip', max: 8, windowSec: MIN },
), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { email } = req.body;
    if (!email) {
      res.status(400).json({ error: 'email requis' });
      return;
    }
    const user = await prisma.user.findUnique({ where: { email }, include: { emailVerification: true } });
    // Pas d'énumération : réponse neutre si l'email n'existe pas ou est déjà vérifié.
    if (!user || user.emailVerified) {
      res.json({ ok: true });
      return;
    }
    const last = user.emailVerification?.lastSentAt;
    if (last && Date.now() - last.getTime() < RESEND_COOLDOWN_MS) {
      res.status(429).json({ error: 'RESEND_COOLDOWN' });
      return;
    }
    const code = await issueCode(user.id, email);
    res.json({ ok: true, ...(emailDevMode ? { devCode: code } : {}) });
  } catch (err) {
    next(err);
  }
});

// Mot de passe oublié : déclenche l'envoi d'un code de réinitialisation.
// Réponse TOUJOURS neutre (anti-énumération) : on ne révèle pas si l'email existe.
router.post('/forgot-password', rateLimit(
  { bucket: 'forgot', by: 'ip', max: 8, windowSec: MIN },
), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { email } = req.body;
    if (!email) {
      res.status(400).json({ error: 'email requis' });
      return;
    }
    const user = await prisma.user.findUnique({ where: { email }, include: { passwordReset: true } });
    // Compte inexistant ou non vérifié : réponse neutre, aucun envoi.
    if (!user || !user.emailVerified) {
      res.json({ ok: true });
      return;
    }
    const last = user.passwordReset?.lastSentAt;
    if (last && Date.now() - last.getTime() < RESEND_COOLDOWN_MS) {
      // Code déjà envoyé récemment : on ne renvoie pas, mais réponse neutre.
      res.json({ ok: true });
      return;
    }
    const code = await issueResetCode(user.id, email);
    res.json({ ok: true, ...(emailDevMode ? { devCode: code } : {}) });
  } catch (err) {
    next(err);
  }
});

// Réinitialisation effective : valide le code et pose le nouveau mot de passe.
router.post('/reset-password', rateLimit(
  { bucket: 'reset', by: 'ip', max: 20, windowSec: MIN },
), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { email, code, newPassword } = req.body;
    if (!email || !code || !newPassword) {
      res.status(400).json({ error: 'email, code et newPassword requis' });
      return;
    }
    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      res.status(400).json({ error: 'Mot de passe trop court (8 caractères minimum)' });
      return;
    }
    const user = await prisma.user.findUnique({ where: { email }, include: { passwordReset: true } });
    const v = user?.passwordReset;
    if (!user || !v) {
      res.status(400).json({ error: 'CODE_INVALID' });
      return;
    }
    if (v.expiresAt.getTime() < Date.now()) {
      res.status(410).json({ error: 'CODE_EXPIRED' });
      return;
    }
    if (v.attempts >= MAX_ATTEMPTS) {
      res.status(429).json({ error: 'TOO_MANY_ATTEMPTS' });
      return;
    }
    const ok = await bcrypt.compare(String(code), v.codeHash);
    if (!ok) {
      await prisma.passwordReset.update({ where: { userId: user.id }, data: { attempts: { increment: 1 } } });
      res.status(400).json({ error: 'CODE_INVALID' });
      return;
    }
    const hashed = await bcrypt.hash(newPassword, 10);
    // tokenVersion incrémenté : un mot de passe réinitialisé révoque tout JWT déjà émis
    // (ex. compte compromis) — cf. audit pré-MEP §2.2, vérifié par authMiddleware.
    const nextTokenVersion = (user.tokenVersion ?? 0) + 1;
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { password: hashed, tokenVersion: nextTokenVersion } }),
      prisma.passwordReset.delete({ where: { userId: user.id } }),
    ]);
    // Sans cette purge, le NOUVEAU token serait refusé jusqu'à expiration du cache (TTL 30 s).
    invalidateAuthIdentity(user.id);
    const token = signToken({ ...user, tokenVersion: nextTokenVersion });
    issueSession(req, res, token);
    res.json({
      token,
      user: publicUser(user),
      memberships: await clubService.listManagedClubs(user.id),
    });
  } catch (err) {
    next(err);
  }
});

// Déconnexion : c'est le SERVEUR qui efface, la page ne peut plus toucher à un cookie
// HttpOnly. Efface aussi les cookies écrits par le site (`token`, `clubId`). Sans session :
// 200 quand même, se déconnecter doit toujours réussir.
router.post('/logout', (req: Request, res: Response) => {
  clearSessionCookies(req, res);
  res.json({ ok: true });
});

// « Voir côté gérant » sur la démo publique : une session du gérant FICTIF, en lecture seule.
// Rien à fournir, donc rien à deviner : le mot de passe du gérant n'est jamais annoncé.
router.post('/demo-view', rateLimit({ bucket: 'demo-view', by: 'ip', max: 60, windowSec: 3600 }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const access = await demoViewAccess();
      if (!access) { res.status(404).json({ error: 'DEMO_UNAVAILABLE' }); return; }
      issueSession(req, res, signDemoViewToken(access.user, access.clubId), DEMO_VIEW_TTL_MS);
      res.json({ ok: true });
    } catch (err) { next(err as Error); }
  });

// « Cette session est-elle celle d'un super-admin ? » — pour le verrou d'invitation du site
// (`frontend/proxy.ts`) : le super-admin connecté passe sans code d'invitation. 204 = oui,
// 401/403 = non. ⚠️ Une session EMPRUNTÉE porte l'identité de la cible : elle ne passe pas.
router.get('/superadmin', authMiddleware, requireSuperAdmin, (_req: AuthRequest, res: Response) => {
  res.status(204).end();
});

// « Qui suis-je », pour une page qui ne peut plus décoder le jeton : sert au bandeau
// d'emprunt d'identité (nom, club, échéance). Le jeton a déjà été vérifié par authMiddleware.
router.get('/session', authMiddleware, (req: AuthRequest, res: Response) => {
  const payload = jwt.decode(requestToken(req) ?? '') as
    | { exp?: number; impersonation?: { sessionId: string; targetName?: string; clubSlug?: string } }
    | null;
  const imp = payload?.impersonation;
  res.json({
    userId: req.user!.id,
    impersonation: imp
      ? { sessionId: imp.sessionId, targetName: imp.targetName ?? null, clubSlug: imp.clubSlug ?? null, exp: payload?.exp ?? 0 }
      : null,
  });
});

// Fin d'emprunt : remet la session super-admin gardée dans `pv_restore` (HttpOnly). Pas
// d'authMiddleware : le jeton emprunté est peut-être déjà expiré ou clos, et c'est normal.
// Un `pv_restore` absent, révoqué ou illisible → déconnexion complète, jamais une session
// restée à moitié empruntée.
router.post('/restore', async (req: Request, res: Response) => {
  const restore = readCookie(req, cookieNames().restore) ?? '';
  const userId = await verifyStreamToken(restore);
  if (!userId) {
    clearSessionCookies(req, res);
    res.json({ restored: false });
    return;
  }
  issueSession(req, res, restore);
  clearRestoreCookie(req, res);
  res.json({ restored: true });
});

// Pont de session du DEV (cf. utils/devBridge.ts). Absent en production.
if (process.env.NODE_ENV !== 'production') {
  router.post('/bridge-code', authMiddleware, (req: AuthRequest, res: Response) => {
    res.json({ code: createBridgeCode(requestToken(req)!) });
  });
  router.post('/bridge', async (req: Request, res: Response) => {
    const token = consumeBridgeCode(typeof req.body?.code === 'string' ? req.body.code : '');
    if (!token || !(await verifyStreamToken(token))) { res.status(400).json({ error: 'BRIDGE_INVALID' }); return; }
    issueSession(req, res, token);
    res.json({ ok: true });
  });
}

export default router;
