import { Router, Request, Response, NextFunction } from 'express';
import { openSiteOnly } from '../middleware/closedSite';
import { ResourceService } from '../services/reservation/resource.service';

const router = Router();
const resourceService = new ResourceService();

function asString(v: unknown): string {
  if (typeof v === 'string') return v;
  if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
  return '';
}

// Détail public d'une ressource (nom, tarif, fuseau, durées proposées, fiche vitrine).
router.get('/:id', openSiteOnly('resource'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const resource = await resourceService.getPublicResource(asString(req.params.id));
    res.json(resource);
  } catch (err) {
    if ((err as Error).message === 'RESOURCE_NOT_FOUND') {
      return void res.status(404).json({ error: 'RESOURCE_NOT_FOUND' });
    }
    next(err);
  }
});

export default router;
