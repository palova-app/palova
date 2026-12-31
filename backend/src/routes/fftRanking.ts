import { Router, Response, NextFunction } from 'express';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { FftRankingService } from '../services/fftRanking/fftRanking.service';
import { FFT_RANKING_ERROR_STATUS } from '../errors/statusTables/fftRanking';
import { routeErrorHandler } from '../errors/routeErrorHandler';

const router = Router();
const fftRanking = new FftRankingService();

const handleError = routeErrorHandler(FFT_RANKING_ERROR_STATUS);

/** La ligue désigne la ligne choisie parmi les candidats (le nom vient toujours du compte). */
export function leagueOf(body: unknown): string {
  const raw = (body as { league?: unknown } | undefined)?.league;
  const league = typeof raw === 'string' ? raw.trim() : '';
  if (!league) throw new Error('VALIDATION_ERROR');
  return league;
}

/** Facultatif : la fiche choisie quand son nom diffère un peu de celui du compte. */
export function nameKeyOf(body: unknown): string | undefined {
  const raw = (body as { nameKey?: unknown } | undefined)?.nameKey;
  return typeof raw === 'string' && raw.length <= 200 ? raw : undefined;
}

router.use(authMiddleware);

router.get('/me', async (req: AuthRequest, res, next) => {
  try { res.json(await fftRanking.stateFor(req.user!.id)); } catch (e) { handleError(e, res, next); }
});

router.post('/me/confirm', async (req: AuthRequest, res, next) => {
  try {
    await fftRanking.confirm(req.user!.id, leagueOf(req.body), { userId: req.user!.id, source: 'PLAYER' }, nameKeyOf(req.body));
    res.json({ ok: true });
  } catch (e) { handleError(e, res, next); }
});

router.post('/me/reject', async (req: AuthRequest, res, next) => {
  try {
    await fftRanking.reject(req.user!.id, leagueOf(req.body), { userId: req.user!.id, source: 'PLAYER' }, nameKeyOf(req.body));
    res.json({ ok: true });
  } catch (e) { handleError(e, res, next); }
});

export default router;
