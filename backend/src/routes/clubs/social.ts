import { Router, Response, NextFunction } from 'express';
import { authMiddleware, AuthRequest } from '../../middleware/auth';
import { followService, friendshipService, socialHubService, handleError, asString } from './shared';

const router = Router();

// --- Amis / suivi ---
router.get('/:slug/friends', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await followService.listClubFriends(asString(req.params.slug), req.user!.id, asString(req.query.q))); }
  catch (err) { handleError(err, res, next); }
});

router.post('/:slug/follows/:userId', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await followService.follow(asString(req.params.slug), req.user!.id, asString(req.params.userId))); }
  catch (err) { handleError(err, res, next); }
});

router.delete('/:slug/follows/:userId', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await followService.unfollow(asString(req.params.slug), req.user!.id, asString(req.params.userId))); }
  catch (err) { handleError(err, res, next); }
});

// --- Amitiés confirmées (demande / réponse / retrait) ---
router.post('/:slug/friends/:userId/request', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await friendshipService.requestFriend(asString(req.params.slug), req.user!.id, asString(req.params.userId))); }
  catch (err) { handleError(err, res, next); }
});
router.post('/:slug/friends/:userId/respond', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await friendshipService.respond(asString(req.params.slug), req.user!.id, asString(req.params.userId), req.body?.accept === true)); }
  catch (err) { handleError(err, res, next); }
});
router.delete('/:slug/friends/:userId', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await friendshipService.removeFriend(req.user!.id, asString(req.params.userId))); }
  catch (err) { handleError(err, res, next); }
});

// --- Hub social : « ça joue bientôt » chez mon cercle + suggestions de joueurs ---
router.get('/:slug/me/friends-agenda', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await socialHubService.friendsAgenda(asString(req.params.slug), req.user!.id)); }
  catch (err) { handleError(err, res, next); }
});
router.get('/:slug/me/player-suggestions', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await socialHubService.playerSuggestions(asString(req.params.slug), req.user!.id)); }
  catch (err) { handleError(err, res, next); }
});


export default router;
