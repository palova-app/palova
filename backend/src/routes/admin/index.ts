import { Router } from 'express';
import { authMiddleware } from '../../middleware/auth';
import { requireClubMember } from '../../middleware/requireClubMember';
import club from './club';
import members from './members';
import reservations from './reservations';
import clubhouse from './clubhouse';
import seriesAndLessons from './seriesAndLessons';
import tournaments from './tournaments';
import events from './events';
import offers from './offers';
import caisse from './caisse';
import stripe from './stripe';
import access from './access';
import levels from './levels';
import communication from './communication';
import presentation from './presentation';
import support from './support';
import operations from './operations';

// Back-office d'un club, découpé par section le 2026-10-13. ⚠️ L'ORDRE des `router.use`
// ci-dessous est celui des routes dans l'ancien `admin.ts` : le changer peut faire servir
// une adresse par une autre route. Une route nouvelle va dans le fichier de sa section.
// mergeParams pour accéder à :clubId défini sur le point de montage.
const router = Router({ mergeParams: true });

// Toutes les routes admin : auth puis appartenance au club.
// Lot 1 : tout membre (OWNER/ADMIN/STAFF) a accès au back-office.
// Lot 2 : permissions fines (ex. STAFF en lecture seule sur le branding).
router.use(authMiddleware, requireClubMember('STAFF'));
router.use(club);
router.use(members);
router.use(reservations);
router.use(clubhouse);
router.use(seriesAndLessons);
router.use(tournaments);
router.use(events);
router.use(offers);
router.use(caisse);
router.use(stripe);
router.use(levels);
router.use(communication);
router.use(presentation);
router.use(support);
router.use(operations);
router.use(access);

export default router;
