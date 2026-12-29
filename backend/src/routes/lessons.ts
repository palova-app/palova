import { Router, Response, NextFunction } from 'express';
import { lessonService } from '../services/lesson/lesson.service';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { openSiteOnly } from '../middleware/closedSite';
import { LESSONS_ERROR_STATUS } from '../errors/statusTables/lessons';
import { routeErrorHandler } from '../errors/routeErrorHandler';

const router = Router();


function asString(v: unknown): string {
  if (typeof v === 'string') return v;
  if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
  return '';
}

const handleError = routeErrorHandler(LESSONS_ERROR_STATUS);

// Détail public d'une séance (pas d'auth).
router.get('/:id', openSiteOnly('lesson'), async (req, res, next) => {
  try { res.json(await lessonService.getPublicLesson(asString(req.params.id))); }
  catch (err) { handleError(err, res, next); }
});

// Liste publique des inscrits (pas d'auth).
router.get('/:id/participants', openSiteOnly('lesson'), async (req, res, next) => {
  try { res.json(await lessonService.listParticipants(asString(req.params.id))); }
  catch (err) { handleError(err, res, next); }
});

// Auto-inscription du joueur connecté à une séance.
router.post('/:id/enrollment', authMiddleware, openSiteOnly('lesson'), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.status(201).json(await lessonService.enroll(asString(req.params.id), req.user!.id)); }
  catch (err) { handleError(err, res, next); }
});

// Annulation de l'inscription du joueur connecté.
router.delete('/:id/enrollment', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await lessonService.cancelEnrollment(asString(req.params.id), req.user!.id)); }
  catch (err) { handleError(err, res, next); }
});

export default router;
