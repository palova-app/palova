import { Router, Response, NextFunction } from 'express';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { requireClubMember, ClubScopedRequest } from '../middleware/requireClubMember';
import { openSiteOnly } from '../middleware/closedSite';
import { waitlistService } from '../services/waitlist/waitlist.service';
import { assertRateLimit } from '../services/infra/rateLimit';
import { WAITLIST_ERROR_STATUS as errors } from '../errors/statusTables/waitlist';

const str = (v: unknown) => typeof v === 'string' ? v : '';
function fail(e: unknown, res: Response, next: NextFunction) {
  const code = (e as Error).message;
  if (errors[code]) { res.status(errors[code]).json({ error: code }); return; }
  next(e);
}
export const waitlistRouter = Router({ mergeParams: true });
waitlistRouter.use(authMiddleware);
waitlistRouter.get('/', async (req: AuthRequest, res, next) => {
  try { res.json(await waitlistService.list(str(req.params.slug), req.user!.id)); } catch (e) { fail(e, res, next); }
});
waitlistRouter.post('/', openSiteOnly('slug'), async (req: AuthRequest, res, next) => {
  try {
    await assertRateLimit('waitlist:create', req.user!.id, 30, 60);
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) throw new Error('WAITLIST_INVALID');
    res.status(201).json(await waitlistService.create(str(req.params.slug), req.user!.id, req.body));
  } catch (e) { fail(e, res, next); }
});
for (const action of ['withdraw', 'manual', 'checkout'] as const) {
  waitlistRouter.post('/:id/' + action, ...(action === 'checkout' ? [openSiteOnly('slug')] : []), async (req: AuthRequest, res, next) => {
    try {
      await assertRateLimit('waitlist:action', req.user!.id, 60, 60);
      res.json(await waitlistService[action](str(req.params.slug), req.user!.id, str(req.params.id)));
    } catch (e) { fail(e, res, next); }
  });
}
export const adminWaitlistRouter = Router({ mergeParams: true });
adminWaitlistRouter.use(authMiddleware, requireClubMember('STAFF'));
adminWaitlistRouter.get('/', async (req: ClubScopedRequest, res, next) => {
  try { res.json({ ...await waitlistService.adminList(req.membership!.clubId), canConfigure: req.membership!.role !== 'STAFF' }); } catch (e) { fail(e, res, next); }
});
adminWaitlistRouter.put('/policy', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res, next) => {
  try { res.json(await waitlistService.savePolicy(req.membership!.clubId, req.body)); } catch (e) { fail(e, res, next); }
});
