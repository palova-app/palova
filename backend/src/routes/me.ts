import { Router, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import bcrypt from 'bcrypt';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { invalidateAuthIdentity } from '../middleware/authCache';
import { signToken } from '../utils/token';
import { issueSession } from '../utils/sessionCookie';
import { Prisma } from '@prisma/client';
import { prisma } from '../db/prisma';
import { ReservationService } from '../services/reservation/reservation.service';
import { TournamentService } from '../services/tournament/tournament.service';
import { EventService } from '../services/event/event.service';
import { lessonService } from '../services/lesson/lesson.service';
import { RatingService } from '../services/rating/rating.service';
import { resolvePreferredSportKey } from '../services/rating/preferredSport';
import { AVATARS_DIR, ensureUploadDirs, randomFileName } from '../utils/uploads';
import { reencodeImage } from '../utils/imagePipeline';
import { AccountService } from '../services/account/account.service';
import { DataExportService } from '../services/account/dataExport.service';
import { assertRateLimit } from '../services/infra/rateLimit';
import { FollowService } from '../services/social/follow.service';
import { FriendshipService } from '../services/social/friendship.service';
import { MatchService } from '../services/match/match.service';
import { ClubService } from '../services/club/club.service';
import { legalService } from '../services/club/legal.service';
import { walletService } from '../services/caisse/wallet.service';

const router = Router();
const reservationService = new ReservationService();
const tournamentService = new TournamentService();
const eventService = new EventService();
const ratingService = new RatingService();
const accountService = new AccountService();
const dataExportService = new DataExportService();
const followService = new FollowService();
const friendshipService = new FriendshipService();
const matchService = new MatchService();
const clubService = new ClubService();

// Champs du profil exposés au joueur (GET /profile, PATCH /, POST /avatar).
const PROFILE_SELECT = {
  id: true, email: true, firstName: true, lastName: true, pseudo: true, phone: true, sex: true,
  birthDate: true, avatarUrl: true, address: true, postalCode: true, city: true,
  locale: true, isSuperAdmin: true, showInLeaderboard: true,
  autoMatchProposals: true, acceptsFriendRequests: true, acceptsDirectMessages: true, statsVisibility: true,
  playingSide: true, dominantHand: true,
  preferredSport: { select: { id: true, key: true, name: true } },
} as const;

const LOCALES = ['fr', 'en', 'es'] as const;
const STATS_VISIBILITY = ['NOBODY', 'FRIENDS', 'CLUB_MEMBERS', 'PALOVA'] as const;
const PLAYING_SIDES = ['LEFT', 'RIGHT', 'BOTH'] as const;
const HANDS = ['RIGHT', 'LEFT'] as const;
const avatarUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 } });

function asString(v: unknown): string {
  if (typeof v === 'string') return v;
  if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
  return '';
}

// Clubs gérés par l'utilisateur connecté (pour le gating UX du back-office).
// accentColor : la carte Gestion de Mon Palova en teinte la tuile à la marque du club.
router.get('/clubs', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await clubService.listManagedClubs(req.user!.id));
  } catch (err) { next(err); }
});

// Adhésions du joueur connecté (clubs dont il est membre, + statut abonné).
router.get('/memberships', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const memberships = await prisma.clubMembership.findMany({
      where: { userId: req.user!.id },
      orderBy: [{ isFavorite: 'desc' }, { club: { name: 'asc' } }],
      select: {
        isSubscriber: true,
        status: true,
        isFavorite: true,
        club: {
          select: {
            id: true, slug: true, name: true, city: true, description: true,
            accentColor: true, logoUrl: true, status: true,
            clubSports: { select: { sport: { select: { key: true, name: true, icon: true } } } },
            _count: { select: { resources: true } },
          },
        },
      },
    });
    // On expose un objet `club` au format ClubSummary (pour rendre des cartes côté accueil),
    // tout en conservant clubId/slug/isSubscriber/status/isFavorite (consommés par ClubHome +
    // /reserver + le menu profil). Filtre sur club.status ACTIVE (statut DU CLUB) — distinct
    // de `status` (statut d'adhésion). Le tri favoris-d'abord vient de Prisma (orderBy
    // ci-dessus) : le front ne retrie jamais cette liste.
    res.json(
      memberships
        .filter((m) => m.club.status === 'ACTIVE')
        .map((m) => ({
          clubId: m.club.id,
          slug: m.club.slug,
          isSubscriber: m.isSubscriber,
          status: m.status,
          isFavorite: m.isFavorite,
          club: {
            id: m.club.id, slug: m.club.slug, name: m.club.name, city: m.club.city,
            description: m.club.description, accentColor: m.club.accentColor, logoUrl: m.club.logoUrl,
            sports: m.club.clubSports.map((cs) => cs.sport),
            resourceCount: m.club._count.resources,
          },
        })),
    );
  } catch (err) { next(err); }
});

// Épingler/désépingler un club (préférence d'affichage privée, ordonne les listes de clubs
// du joueur — menu profil + rails de découverte). N'entre dans aucune décision d'autorisation.
router.put('/memberships/:clubId/favorite', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { favorite } = req.body;
    if (typeof favorite !== 'boolean') return void res.status(400).json({ error: 'favorite invalide' });
    const clubId = asString(req.params.clubId);
    const result = await prisma.clubMembership.updateMany({
      where: { userId: req.user!.id, clubId },
      data: { isFavorite: favorite },
    });
    if (result.count === 0) return void res.status(404).json({ error: 'MEMBERSHIP_NOT_FOUND' });
    res.json({ clubId, isFavorite: favorite });
  } catch (err) { next(err); }
});

// Quitter un club (auto-service) : sort le joueur du fichier membres. L'adhésion se recrée
// automatiquement à la prochaine réservation/join dans ce club (ensureActiveMembership, holdSlot).
router.delete('/memberships/:clubId', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await clubService.leaveClub(asString(req.params.clubId), req.user!.id);
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof Error && err.message === 'MEMBER_IS_STAFF') return void res.status(409).json({ error: 'MEMBER_IS_STAFF' });
    if (err instanceof Error && err.message === 'MEMBERSHIP_BLOCKED') return void res.status(409).json({ error: 'MEMBERSHIP_BLOCKED' });
    if (err instanceof Error && err.message === 'MEMBERSHIP_NOT_FOUND') return void res.status(404).json({ error: 'MEMBERSHIP_NOT_FOUND' });
    next(err);
  }
});

// Réservations du joueur connecté.
router.get('/reservations', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await reservationService.listUserReservations(req.user!.id));
  } catch (err) { next(err); }
});

// Profil du joueur connecté (pour savoir si tél/sexe sont renseignés).
router.get('/profile', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: PROFILE_SELECT });
    if (!user) return void res.json(user);
    const legal = await legalService.statusFor(req.user!.id);
    res.json({ ...user, legal });
  } catch (err) { next(err); }
});

// Acceptation d'une nouvelle version d'un document légal depuis le bandeau « conditions ont évolué ».
router.post('/legal/accept', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const document = String(req.body?.document ?? '');
    if (!['CGU', 'PRIVACY', 'CGV_SAAS'].includes(document)) {
      return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    }
    let clubId: string | null = null;
    if (typeof req.body?.clubId === 'string' && req.body.clubId) {
      const owns = await prisma.clubMember.findFirst({
        where: { userId: req.user!.id, clubId: req.body.clubId, role: 'OWNER' },
        select: { id: true },
      });
      if (owns) clubId = req.body.clubId;
    }
    await legalService.record({
      userId: req.user!.id,
      document: document as 'CGU' | 'PRIVACY' | 'CGV_SAAS',
      context: clubId ? 'admin_gate' : 'update_banner',
      clubId,
    });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Mise à jour du profil : téléphone, sexe, date de naissance, langue.
router.patch('/', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // `pseudo` n'est volontairement plus lu du corps (2026-07-29) : le joueur est affiché
    // sous « Prénom Nom » partout, donc plus rien ne doit en définir un. La colonne reste
    // en base — un pseudo déjà saisi est conservé mais n'est ni affiché ni modifiable.
    const { phone, sex, birthDate, locale, showInLeaderboard, autoMatchProposals, acceptsFriendRequests, acceptsDirectMessages, statsVisibility, preferredSportId, address, postalCode, city, playingSide, dominantHand } = req.body;
    const data: { phone?: string | null; sex?: 'MALE' | 'FEMALE' | null; birthDate?: Date | null; locale?: string | null; showInLeaderboard?: boolean; autoMatchProposals?: boolean; acceptsFriendRequests?: boolean; acceptsDirectMessages?: boolean; statsVisibility?: 'NOBODY' | 'FRIENDS' | 'CLUB_MEMBERS' | 'PALOVA'; preferredSportId?: string | null; address?: string | null; postalCode?: string | null; city?: string | null; playingSide?: 'LEFT' | 'RIGHT' | 'BOTH' | null; dominantHand?: 'RIGHT' | 'LEFT' | null } = {};
    if (phone !== undefined) data.phone = typeof phone === 'string' && phone.trim() ? phone.trim() : null;
    if (address !== undefined) data.address = typeof address === 'string' && address.trim() ? address.trim() : null;
    if (postalCode !== undefined) data.postalCode = typeof postalCode === 'string' && postalCode.trim() ? postalCode.trim() : null;
    if (city !== undefined) data.city = typeof city === 'string' && city.trim() ? city.trim() : null;
    if (sex !== undefined) {
      if (sex !== null && sex !== 'MALE' && sex !== 'FEMALE') return void res.status(400).json({ error: 'sex invalide' });
      data.sex = sex;
    }
    if (birthDate !== undefined) {
      if (birthDate === null) data.birthDate = null;
      else {
        const parsed = typeof birthDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(birthDate) ? new Date(birthDate) : null;
        // new Date('2026-02-30') glisse en mars : on revérifie que l'ISO retombe sur la saisie.
        if (!parsed || isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== birthDate) {
          return void res.status(400).json({ error: 'birthDate invalide' });
        }
        data.birthDate = parsed;
      }
    }
    if (locale !== undefined) {
      if (locale !== null && !LOCALES.includes(locale)) return void res.status(400).json({ error: 'locale invalide' });
      data.locale = locale;
    }
    if (showInLeaderboard !== undefined) {
      if (typeof showInLeaderboard !== 'boolean') return void res.status(400).json({ error: 'showInLeaderboard invalide' });
      data.showInLeaderboard = showInLeaderboard;
    }
    if (autoMatchProposals !== undefined) {
      if (typeof autoMatchProposals !== 'boolean') return void res.status(400).json({ error: 'autoMatchProposals invalide' });
      data.autoMatchProposals = autoMatchProposals;
    }
    if (acceptsFriendRequests !== undefined) {
      if (typeof acceptsFriendRequests !== 'boolean') return void res.status(400).json({ error: 'acceptsFriendRequests invalide' });
      data.acceptsFriendRequests = acceptsFriendRequests;
    }
    if (acceptsDirectMessages !== undefined) {
      if (typeof acceptsDirectMessages !== 'boolean') return void res.status(400).json({ error: 'acceptsDirectMessages invalide' });
      data.acceptsDirectMessages = acceptsDirectMessages;
    }
    if (statsVisibility !== undefined) {
      if (!STATS_VISIBILITY.includes(statsVisibility)) return void res.status(400).json({ error: 'statsVisibility invalide' });
      data.statsVisibility = statsVisibility;
    }
    if (playingSide !== undefined) {
      if (playingSide !== null && !PLAYING_SIDES.includes(playingSide)) return void res.status(400).json({ error: 'playingSide invalide' });
      data.playingSide = playingSide;
    }
    if (dominantHand !== undefined) {
      if (dominantHand !== null && !HANDS.includes(dominantHand)) return void res.status(400).json({ error: 'dominantHand invalide' });
      data.dominantHand = dominantHand;
    }
    if (preferredSportId !== undefined) {
      if (preferredSportId === null) {
        data.preferredSportId = null;
      } else {
        if (typeof preferredSportId !== 'string') return void res.status(400).json({ error: 'preferredSportId invalide' });
        const sport = await prisma.sport.findUnique({ where: { id: preferredSportId }, select: { id: true, published: true } });
        if (!sport || !sport.published) return void res.status(400).json({ error: 'preferredSportId invalide' });
        data.preferredSportId = preferredSportId;
      }
    }
    const user = await prisma.user.update({ where: { id: req.user!.id }, data, select: PROFILE_SELECT });
    res.json(user);
  } catch (err) { next(err); }
});

// Avatar : upload d'une photo (JPEG/PNG/WebP, 2 Mo max), remplace l'ancienne.
router.post('/avatar', authMiddleware, (req: AuthRequest, res: Response, next: NextFunction) => {
  avatarUpload.single('avatar')(req, res, async (err: unknown) => {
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
      // Qualité relevée (82 → 95) : la photo de profil mérite moins de compression que le
      // reste des images ré-encodées par le même pipeline.
      try { processed = await reencodeImage(file.buffer, 2048, 95); }
      catch { return void res.status(400).json({ error: 'Format d’image non supporté (JPEG, PNG ou WebP)' }); }
      const previous = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { avatarUrl: true } });
      // Nom opaque : jamais le userId (l'URL finit sur des pages publiques/anonymes).
      const filename = randomFileName(processed.ext);
      ensureUploadDirs();
      await fs.promises.writeFile(path.join(AVATARS_DIR, filename), processed.buffer);
      const user = await prisma.user.update({
        where: { id: req.user!.id },
        data: { avatarUrl: `/uploads/avatars/${filename}` },
        select: PROFILE_SELECT,
      });
      // Nettoyage best-effort de l'ancienne photo (jamais bloquant).
      if (previous?.avatarUrl?.startsWith('/uploads/avatars/')) {
        fs.promises.unlink(path.join(AVATARS_DIR, path.basename(previous.avatarUrl))).catch(() => {});
      }
      res.json(user);
    } catch (e) { next(e as Error); }
  });
});

// Inscriptions tournois du joueur connecté.
router.get('/tournaments', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await tournamentService.listUserRegistrations(req.user!.id)); }
  catch (err) { next(err); }
});

// Joueurs que le joueur connecté suit (amis), filtrables par nom.
router.get('/following', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await followService.listFollowing(req.user!.id, typeof req.query.q === 'string' ? req.query.q : undefined)); }
  catch (err) { next(err); }
});

// Joueurs qui suivent le joueur connecté.
router.get('/followers', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await followService.listFollowers(req.user!.id)); }
  catch (err) { next(err); }
});

// Amitiés confirmées du joueur connecté (filtrables par nom).
router.get('/friendships', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await friendshipService.listFriends(req.user!.id, typeof req.query.q === 'string' ? req.query.q : undefined)); }
  catch (err) { next(err); }
});

// Demandes d'ami en attente (reçues + envoyées).
router.get('/friend-requests', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await friendshipService.listRequests(req.user!.id)); }
  catch (err) { next(err); }
});

// Inscriptions actives du joueur aux animations (tous clubs).
router.get('/events', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await eventService.listUserRegistrations(req.user!.id)); }
  catch (err) { next(err); }
});

// Inscriptions du joueur aux séances de cours (tous clubs).
router.get('/lessons', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await lessonService.listUserEnrollments(req.user!.id)); }
  catch (err) { next(err); }
});

// Niveau du joueur connecté pour un sport (défaut = sport préféré du joueur, sinon padel).
router.get('/rating', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const sport = await resolvePreferredSportKey(req.user!.id, req.query.sport);
    res.json(await ratingService.getForDisplay(req.user!.id, sport));
  } catch (err) {
    if (err instanceof Error && err.message === 'SPORT_NOT_FOUND') return res.status(404).json({ error: 'SPORT_NOT_FOUND' });
    next(err);
  }
});

// Historique des matchs du joueur connecté.
router.get('/matches', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const meId = req.user!.id;
    const rows = await prisma.matchPlayer.findMany({
      where: { userId: meId },
      orderBy: { match: { playedAt: 'desc' } },
      select: {
        confirmation: true, team: true, ratingAfter: true,
        match: {
          select: {
            id: true, status: true, sets: true, playedAt: true, winningTeam: true, competitive: true,
            // `disputedAt` : les deux équipes ont proposé un score — sans accord, le match sera annulé.
            confirmDeadline: true, reservationId: true, disputedAt: true,
            // slug : « Mes matchs » vit dans Mon agenda, qui se cloisonne par club côté client.
            club: { select: { name: true, slug: true } },
            sport: { select: { name: true } },
            reservation: { select: { resource: { select: { name: true } } } },
            players: { select: { userId: true, team: true, confirmation: true, user: { select: { firstName: true, lastName: true, pseudo: true } } } },
            _count: { select: { comments: true } },
          },
        },
      },
    });
    res.json(rows.map((r) => ({
      matchId: r.match.id, status: r.match.status, sets: r.match.sets, playedAt: r.match.playedAt,
      confirmDeadline: r.match.confirmDeadline, disputedAt: r.match.disputedAt,
      winningTeam: r.match.winningTeam, competitive: r.match.competitive, myTeam: r.team, myConfirmation: r.confirmation,
      ratingAfter: r.ratingAfter,
      needsMyConfirmation: r.match.status === 'PENDING' && r.confirmation === 'PENDING',
      reservationId: r.match.reservationId,
      club: { name: r.match.club.name, slug: r.match.club.slug },
      sport: { name: r.match.sport.name },
      resource: r.match.reservation?.resource ? { name: r.match.reservation.resource.name } : null,
      players: r.match.players.map((p) => ({
        userId: p.userId, team: p.team, firstName: p.user.firstName, lastName: p.user.lastName, pseudo: p.user.pseudo,
        isMe: p.userId === meId, confirmation: p.confirmation,
      })),
      commentCount: r.match._count.comments,
    })));
  } catch (err) { next(err); }
});

// Réservations padel jouées, prêtes à saisir (participant, pas seulement organisateur).
router.get('/matches/to-record', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await matchService.listToRecord(req.user!.id, new Date()));
  } catch (err) { next(err); }
});

// Matchs en attente de MA confirmation (alerte, DTO léger — historique complet sur /matches).
router.get('/matches/to-confirm', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await matchService.listToConfirm(req.user!.id));
  } catch (err) { next(err); }
});

// Portefeuille cross-club (Mon Palova) : abonnements + carnets utilisables, groupés par club.
router.get('/wallet', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await walletService.listMyWallet(req.user!.id));
  } catch (err) { next(err); }
});

// Historique de progression du niveau (snapshots ratingAfter par match confirmé).
router.get('/rating/history', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const sport = await resolvePreferredSportKey(req.user!.id, req.query.sport);
    const rows = await prisma.matchPlayer.findMany({
      where: { userId: req.user!.id, ratingAfter: { not: null }, match: { sport: { key: sport }, status: 'CONFIRMED' } },
      orderBy: { match: { playedAt: 'asc' } },
      select: { ratingAfter: true, match: { select: { playedAt: true } } },
    });
    res.json(rows.map((r) => ({ playedAt: r.match.playedAt, level: r.ratingAfter })));
  } catch (err) { next(err); }
});

// Auto-évaluation du niveau. selfLevel 1–8, ou null pour « passer » (départ neutre).
router.post('/rating/calibrate', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const sport = await resolvePreferredSportKey(req.user!.id, req.body.sport);
    const raw = req.body.selfLevel;
    const selfLevel = raw === null || raw === undefined ? null : Number(raw);
    res.json(await ratingService.calibrate(req.user!.id, sport, selfLevel));
  } catch (err) {
    if (err instanceof Error && err.message === 'VALIDATION_ERROR') return res.status(400).json({ error: 'VALIDATION_ERROR' });
    if (err instanceof Error && err.message === 'SPORT_NOT_FOUND') return res.status(404).json({ error: 'SPORT_NOT_FOUND' });
    next(err);
  }
});

// Changement de mot de passe par l'utilisateur connecté (il fournit l'ancien).
router.post('/password', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword || typeof currentPassword !== 'string') {
      return void res.status(400).json({ error: 'currentPassword et newPassword requis' });
    }
    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      return void res.status(400).json({ error: 'Mot de passe trop court (8 caractères minimum)' });
    }
    if (newPassword === currentPassword) {
      return void res.status(400).json({ error: 'SAME_PASSWORD' });
    }
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { id: true, email: true, password: true, tokenVersion: true },
    });
    if (!user || !(await bcrypt.compare(currentPassword, user.password))) {
      return void res.status(401).json({ error: 'INVALID_PASSWORD' });
    }
    const hashed = await bcrypt.hash(newPassword, 10);
    // Changer son mot de passe doit RÉVOQUER les sessions déjà ouvertes : c'est le geste de
    // remédiation évident après un vol de jeton, et il ne coupait rien (le JWT volé restait
    // valide 7 j). Même mécanique que /auth/reset-password, qui le faisait déjà.
    const nextTokenVersion = (user.tokenVersion ?? 0) + 1;
    await prisma.user.update({
      where: { id: user.id },
      data: { password: hashed, tokenVersion: nextTokenVersion },
    });
    // Sans cette purge, le NOUVEAU jeton serait refusé jusqu'à expiration du cache (TTL 30 s).
    invalidateAuthIdentity(user.id);
    // Jeton frais rendu à l'appelant pour que SA session survive à la révocation — sinon
    // l'utilisateur se déconnecte lui-même en sécurisant son compte.
    const token = signToken({ ...user, tokenVersion: nextTokenVersion });
    issueSession(req, res, token);
    res.json({ ok: true, token });
  } catch (err) { next(err); }
});

// Export RGPD (portabilité) — JSON synchrone, 1 export / heure.
router.get('/export', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertRateLimit('data-export', req.user!.id, 1, 3600);
    const data = await dataExportService.buildExport(req.user!.id);
    res.setHeader('Content-Disposition', 'attachment; filename="palova-mes-donnees.json"');
    res.json(data);
  } catch (err) {
    if ((err as Error).message === 'RATE_LIMITED') return void res.status(429).json({ error: 'RATE_LIMITED' });
    next(err);
  }
});

// Résumé avant suppression : blocages (unique OWNER) + avertissements (résas/abos/soldes).
router.get('/account-deletion-summary', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await accountService.getDeletionSummary(req.user!.id)); }
  catch (err) { next(err); }
});

// Suppression (anonymisation) du compte. Re-saisie du mot de passe requise.
router.delete('/', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { password } = req.body;
    if (!password || typeof password !== 'string') {
      return void res.status(400).json({ error: 'password requis' });
    }
    res.json(await accountService.deleteAccount(req.user!.id, password));
  } catch (err) {
    const msg = (err as Error).message;
    if (msg === 'INVALID_PASSWORD') return void res.status(401).json({ error: 'INVALID_PASSWORD' });
    if (msg === 'OWNS_CLUB') return void res.status(409).json({ error: 'OWNS_CLUB', clubs: (err as Error & { clubs?: string[] }).clubs ?? [] });
    next(err);
  }
});

export default router;
