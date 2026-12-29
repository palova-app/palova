import { Router, Response, NextFunction } from 'express';
import { authMiddleware, AuthRequest } from '../../middleware/auth';
import { openSiteOnly } from '../../middleware/closedSite';
import { matchAlertService, slotAlertService, handleError, asString } from './shared';

const router = Router();

// --- Alertes de parties ouvertes (recherche ponctuelle datée) ---
router.get('/:slug/match-alerts', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await matchAlertService.listMine(asString(req.params.slug), req.user!.id)); }
  catch (err) { handleError(err, res, next); }
});
router.post('/:slug/match-alerts', authMiddleware, openSiteOnly('slug'), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const level = { targetLevelMin: req.body?.targetLevelMin ?? null, targetLevelMax: req.body?.targetLevelMax ?? null };
    const body = req.body?.recurring === true
      ? {
          recurring: true as const,
          daysOfWeek: Array.isArray(req.body?.daysOfWeek) ? req.body.daysOfWeek : [],
          from: asString(req.body?.from), to: asString(req.body?.to),
          endsAt: req.body?.endsAt ?? null,
          ...level,
        }
      : { date: asString(req.body?.date), from: asString(req.body?.from), to: asString(req.body?.to), ...level };
    res.json(await matchAlertService.create(asString(req.params.slug), req.user!.id, body));
  } catch (err) { handleError(err, res, next); }
});
router.delete('/:slug/match-alerts/:id', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await matchAlertService.remove(asString(req.params.slug), req.user!.id, asString(req.params.id))); }
  catch (err) { handleError(err, res, next); }
});

// --- Alertes de créneau (« un terrain s'est libéré ») — objet distinct des alertes de
// parties : ici on veut ACHETER un terrain, pas rejoindre des gens. Quotas propres.
router.get('/:slug/slot-alerts', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await slotAlertService.listMine(asString(req.params.slug), req.user!.id)); }
  catch (err) { handleError(err, res, next); }
});
router.post('/:slug/slot-alerts', authMiddleware, openSiteOnly('slug'), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const body = req.body?.recurring === true
      ? {
          recurring: true as const,
          daysOfWeek: Array.isArray(req.body?.daysOfWeek) ? req.body.daysOfWeek : [],
          from: asString(req.body?.from), to: asString(req.body?.to),
          endsAt: req.body?.endsAt ?? null,
        }
      : { date: asString(req.body?.date), from: asString(req.body?.from), to: asString(req.body?.to) };
    res.json(await slotAlertService.create(asString(req.params.slug), req.user!.id, body));
  } catch (err) { handleError(err, res, next); }
});
router.delete('/:slug/slot-alerts/:id', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await slotAlertService.remove(asString(req.params.slug), req.user!.id, asString(req.params.id))); }
  catch (err) { handleError(err, res, next); }
});


export default router;
