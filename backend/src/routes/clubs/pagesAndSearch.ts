import { Router, Response, NextFunction } from 'express';
import { ClubPageKind } from '@prisma/client';
import { authMiddleware, AuthRequest } from '../../middleware/auth';
import { clubService, clubPageService, PAGE_KINDS, handleError, asString } from './shared';

const router = Router();

// FAQ publique : socle Palova interpolé + items publiés du club.
router.get('/:slug/faq', async (req, res, next) => {
  try { res.json(await clubPageService.getPublicFaq(asString(req.params.slug))); }
  catch (err) { handleError(err, res, next); }
});

// Page de contenu publiée (CGV, mentions légales, confidentialité, offres).
router.get('/:slug/pages/:kind', async (req, res, next) => {
  try {
    const kind = asString(req.params.kind).toUpperCase() as ClubPageKind;
    if (!PAGE_KINDS.has(kind)) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    res.json(await clubPageService.getPublicPage(asString(req.params.slug), kind));
  } catch (err) { handleError(err, res, next); }
});

// Recherche de membres du club par nom (réservé aux membres ; pour choisir un coéquipier de tournoi).
router.get('/:slug/members/search', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await clubService.searchMembers(asString(req.params.slug), req.user!.id, asString(req.query.q))); }
  catch (err) { handleError(err, res, next); }
});


export default router;
