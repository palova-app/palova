import { Router, Response, NextFunction } from 'express';
import { authMiddleware, AuthRequest } from '../../middleware/auth';
import { lessonService } from '../../services/lesson/lesson.service';
import { ensureActiveMembership } from '../../services/club/membership';
import { handleError, asString } from './shared';

const router = Router();

// Cours du coach (?scope=upcoming|past). 403 NOT_A_COACH si pas de ligne coach active.
// ensureActiveMembership : le coach devient membre actif (idempotent) → le picker de membres marche.
router.get('/:slug/me/coach/lessons', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    const coach = await lessonService.resolveCoach(clubId, req.user!.id);
    if (!coach) throw new Error('NOT_A_COACH');
    const scope = asString(req.query.scope) === 'past' ? 'past' : 'upcoming';
    res.json(await lessonService.listCoachLessons(clubId, coach.id, scope));
  } catch (err) { handleError(err, res, next); }
});

// Inscription d'un élève par le coach (sur SON cours).
router.post('/:slug/me/coach/lessons/:lessonId/students', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    const coach = await lessonService.resolveCoach(clubId, req.user!.id);
    if (!coach) throw new Error('NOT_A_COACH');
    const userId = asString(req.body?.userId);
    if (!userId) throw new Error('VALIDATION_ERROR');
    res.status(201).json(await lessonService.coachEnrollStudent(clubId, coach.id, asString(req.params.lessonId), userId));
  } catch (err) { handleError(err, res, next); }
});

// Retrait d'un élève par le coach (sur SON cours).
router.delete('/:slug/me/coach/lessons/:lessonId/students/:enrollId', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: clubId } = await ensureActiveMembership(asString(req.params.slug), req.user!.id);
    const coach = await lessonService.resolveCoach(clubId, req.user!.id);
    if (!coach) throw new Error('NOT_A_COACH');
    res.json(await lessonService.coachRemoveStudent(clubId, coach.id, asString(req.params.lessonId), asString(req.params.enrollId)));
  } catch (err) { handleError(err, res, next); }
});


export default router;
