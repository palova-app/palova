import { Router, Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth';
import { ImpersonationService } from '../services/platform/impersonation.service';

const router = Router();
const impersonationService = new ImpersonationService();

// Hors /api/platform et hors requireSuperAdmin À DESSEIN : pendant une impersonation,
// req.user EST la personne ciblée (jamais elle-même super-admin) — requireSuperAdmin
// rejetterait donc systématiquement cet appel. Le garde est interne à la route :
// soit le jeton appelant porte CE sessionId (fin de sa propre session), soit
// l'appelant est le super-admin enregistré comme propriétaire (jeton réel, autre onglet).
router.post('/:sessionId/end', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const sessionId = req.params.sessionId as string;
    const session = await impersonationService.getSession(sessionId);
    if (!session) { res.status(404).json({ error: 'SESSION_NOT_FOUND' }); return; }
    const isSelf = req.impersonation?.sessionId === sessionId;
    const isOwner = req.user?.id === session.superAdminId;
    if (!isSelf && !isOwner) { res.status(403).json({ error: 'FORBIDDEN' }); return; }
    await impersonationService.end(sessionId);
    res.json({ endedAt: new Date().toISOString() });
  } catch (err) { next(err); }
});

export default router;
