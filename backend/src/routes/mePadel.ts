import { Router } from 'express';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { PlayerRankService } from '../services/playerRank/playerRank.service';
import { fftSheetFor } from '../services/playerRank/fftSheet';
import { padelResultsFor } from '../services/playerRank/results';
import { PLAYER_RANK_ERROR_STATUS } from '../errors/statusTables/playerRank';
import { routeErrorHandler } from '../errors/routeErrorHandler';

/** « Mon padel » : le rang que le joueur déclare, son objectif, et qui peut le voir. */
const router = Router();
const ranks = new PlayerRankService();
const handleError = routeErrorHandler(PLAYER_RANK_ERROR_STATUS);

router.use(authMiddleware);

router.get('/', async (req: AuthRequest, res, next) => {
  try { res.json(await ranks.get(req.user!.id)); } catch (e) { handleError(e, res, next); }
});
// Mes chiffres officiels ; `sheet: null` tant que ma fiche n'est pas trouvée dans un classement chargé.
router.get('/sheet', async (req: AuthRequest, res, next) => {
  try { res.json({ sheet: await fftSheetFor(req.user!.id) }); } catch (e) { handleError(e, res, next); }
});
router.get('/results', async (req: AuthRequest, res, next) => {
  try { res.json(await padelResultsFor(req.user!.id)); } catch (e) { handleError(e, res, next); }
});
router.put('/ranks', async (req: AuthRequest, res, next) => {
  try { res.json(await ranks.saveRank(req.user!.id, req.body ?? {})); } catch (e) { handleError(e, res, next); }
});
router.delete('/ranks/:month', async (req: AuthRequest, res, next) => {
  try { res.json(await ranks.deleteRank(req.user!.id, String(req.params.month))); } catch (e) { handleError(e, res, next); }
});
router.patch('/settings', async (req: AuthRequest, res, next) => {
  try { res.json(await ranks.saveSettings(req.user!.id, req.body ?? {})); } catch (e) { handleError(e, res, next); }
});

export default router;
