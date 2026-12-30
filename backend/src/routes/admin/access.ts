import { Router, Response, NextFunction } from 'express';
import { requireClubMember, ClubScopedRequest } from '../../middleware/requireClubMember';
import { accessControl } from '../../services/access/accessControl.service';
import { asString, handleError } from './shared';

const router = Router({ mergeParams: true });

// Code de porte : réservé au GÉRANT (OWNER). Il y confie le compte qui ouvre toutes ses portes.
type Handler = (req: ClubScopedRequest) => Promise<unknown>;
const run = (fn: Handler) => async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await fn(req)); } catch (err) { handleError(err, res, next); }
};
const owner = requireClubMember('OWNER');

router.get('/access', owner, run((req) => accessControl.getSettings(req.membership!.clubId)));
router.put('/access', owner, run((req) => accessControl.saveSettings(req.membership!.clubId, req.body ?? {})));
// POST et non GET : des identifiants à vérifier ne passent jamais dans une adresse.
router.post('/access/areas', owner, run(async (req) => ({ areas: await accessControl.listAreas(req.membership!.clubId, req.body ?? {}) })));
router.post('/access/test', owner, run((req) => accessControl.testDoor(req.membership!.clubId, req.body?.areaId)));
router.post('/access/retry', owner, run((req) => accessControl.retry(req.membership!.clubId, asString(req.body?.reservationId))));

export default router;
