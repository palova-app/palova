import { Router, Response, NextFunction } from 'express';
import { ClubScopedRequest } from '../../middleware/requireClubMember';
import { asString, handleError } from './shared';
import { CounterSearchService } from '../../services/club/counterSearch.service';
import { TasksService } from '../../services/club/tasks.service';

const router = Router({ mergeParams: true });
const search = new CounterSearchService();
const tasks = new TasksService();

router.get('/counter-search', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await search.search(req.membership!.clubId, req.query.q)); }
  catch (err) { handleError(err, res, next); }
});
router.get('/tasks', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await tasks.list(req.membership!.clubId, req.user!.id, req.query)); }
  catch (err) { handleError(err, res, next); }
});
router.post('/tasks', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.status(201).json(await tasks.create(req.membership!.clubId, req.user!.id, req.body)); }
  catch (err) { handleError(err, res, next); }
});
router.patch('/tasks/:id', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await tasks.update(req.membership!.clubId, req.user!.id, asString(req.params.id), req.body)); }
  catch (err) { handleError(err, res, next); }
});

export default router;
