import { Router } from 'express';
import publicClub from './publicClub';
import coach from './coach';
import referee from './referee';
import pagesAndSearch from './pagesAndSearch';
import social from './social';
import alerts from './alerts';
import openMatches from './openMatches';
import groupChats from './groupChats';
import me from './me';
import paymentsAndClub from './paymentsAndClub';

// Routes /api/clubs, découpées par section le 2026-10-13. ⚠️ L'ORDRE des `router.use`
// ci-dessous est celui des routes dans l'ancien `clubs.ts` : le changer peut faire servir
// une adresse par une autre route (`/_resolve/:slug` doit passer avant `/:slug/*`, et
// `GET /:slug` reste la toute dernière). Une route nouvelle va dans le fichier de sa section.
const router = Router();

router.use(publicClub);
router.use(coach);
router.use(referee);
router.use(pagesAndSearch);
router.use(social);
router.use(alerts);
router.use(openMatches);
router.use(groupChats);
router.use(me);
router.use(paymentsAndClub);

export default router;
