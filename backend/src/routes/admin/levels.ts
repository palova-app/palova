import { Router, Response, NextFunction } from 'express';
import { requireClubMember, ClubScopedRequest } from '../../middleware/requireClubMember';
import { prisma } from '../../db/prisma';
import { matchService } from '../../services/match/match.service';
import { notifyLevelAdjusted } from '../../email/notifications';
import { reportError } from '../../observability/reportError';
import { ratingService, asString, assertLevelSystem, assertClubMember, handleError } from './shared';

const router = Router({ mergeParams: true });

// --- Historique des matchs (annulation par le club) ---

router.get('/matches', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    await assertLevelSystem(asString(req.params.clubId));
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const where: { clubId: string; status?: any } = { clubId: asString(req.params.clubId) };
    if (status) where.status = status;
    const matches = await prisma.match.findMany({
      where, orderBy: { playedAt: 'desc' },
      // L'historique d'un club grossit sans fin et l'écran n'en montre que le haut.
      take: 200,
      select: {
        id: true, status: true, sets: true, playedAt: true, winningTeam: true, confirmDeadline: true,
        players: { select: { userId: true, team: true, confirmation: true, user: { select: { firstName: true, lastName: true } } } },
        _count: { select: { comments: true } },
      },
    });
    res.json(matches.map((m) => ({
      id: m.id, status: m.status, sets: m.sets, playedAt: m.playedAt,
      winningTeam: m.winningTeam, confirmDeadline: m.confirmDeadline,
      players: m.players, commentCount: m._count.comments,
    })));
  } catch (err) { handleError(err, res, next); }
});

router.post('/matches/:matchId/void', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    await assertLevelSystem(asString(req.params.clubId));
    const reason = typeof req.body.reason === 'string' ? req.body.reason : '';
    await matchService.voidMatch(asString(req.params.matchId), asString(req.params.clubId), req.user!.id, reason);
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

// --- Override admin du niveau d'un membre ---
// Réservé OWNER/ADMIN : corrige un niveau (PlayerRating) GLOBAL ; le club n'est qu'un contexte d'audit.

router.post('/members/:userId/level', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const clubId = asString(req.params.clubId);
    const userId = asString(req.params.userId);
    await assertLevelSystem(clubId);
    await assertClubMember(userId, clubId);
    const sportKey = asString(req.body?.sportKey);
    const level = req.body?.level;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
    const display = await ratingService.adminSetLevel(userId, sportKey, level, req.user!.id, { reason, clubId });
    // Le joueur doit savoir qu'on a bougé son niveau — il est GLOBAL, la correction le suit
    // partout. Best-effort : elle est déjà écrite, un envoi raté ne doit pas la défaire.
    // ⚠️ Notifié ICI et pas dans le service : `notifications.ts` importe déjà `rating.service.ts`,
    // l'inverse fermerait un cycle. `adminSetLevel` n'a que cet appelant.
    // `Promise.resolve(...)` et pas `.catch()` direct : motif `safeNotify`, qui tient même si
    // l'appelée ne rend pas de promesse.
    Promise.resolve(notifyLevelAdjusted(userId, clubId, sportKey, level, reason))
      .catch((e) => reportError(e, { source: 'adminSetLevel:notify', userId }));
    res.json(display);
  } catch (err) { handleError(err, res, next); }
});

router.get('/members/:userId/level', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const clubId = asString(req.params.clubId);
    const userId = asString(req.params.userId);
    await assertLevelSystem(clubId);
    await assertClubMember(userId, clubId);
    // Liste des sports : ceux proposés par le club (fiche admin contextualisée au club).
    const clubSports = await prisma.clubSport.findMany({
      where: { clubId }, select: { sport: { select: { key: true } } },
    });
    const sportKeys = clubSports.map((cs) => cs.sport.key);
    const payload = await ratingService.getMemberLevelAdmin(userId, sportKeys);
    res.json(payload);
  } catch (err) { handleError(err, res, next); }
});


export default router;
