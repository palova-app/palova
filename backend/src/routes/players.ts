import { Router, Response, NextFunction } from 'express';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { PlayerProfileService } from '../services/player/playerProfile.service';
import { assertRateLimit } from '../services/infra/rateLimit';

const router = Router();
const playerProfileService = new PlayerProfileService();

function asString(v: unknown): string {
  if (typeof v === 'string') return v;
  if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
  return '';
}

function playerError(err: unknown, res: Response, next: NextFunction): void {
  const map: Record<string, number> = { PLAYER_NOT_FOUND: 404, RATE_LIMITED: 429 };
  if (err instanceof Error && map[err.message]) { res.status(map[err.message]).json({ error: err.message }); return; }
  next(err as Error);
}

router.get('/:userId', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const raw = Number(req.query.matchesLimit);
    const matchesLimit = Number.isFinite(raw) && raw > 0 ? Math.min(50, Math.floor(raw)) : 10;
    // Borné à 60 caractères : ce champ cherche un nom de joueur, pas une phrase — et la
    // recherche est un balayage en mémoire sur tout l'historique.
    const playerQuery = asString(req.query.q).slice(0, 60);
    res.json(await playerProfileService.getProfile(req.user!.id, asString(req.params.userId), matchesLimit, playerQuery));
  } catch (err) { playerError(err, res, next); }
});

// Toujours { ok: true } : jamais d'erreur métier exposée (self/bloqué → succès muet, cf. service).
router.post('/:userId/stats-request', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertRateLimit('stats-request', req.user!.id, 20, 3600);
    await playerProfileService.requestStats(req.user!.id, asString(req.params.userId));
    res.json({ ok: true });
  } catch (err) { playerError(err, res, next); }
});

export default router;
