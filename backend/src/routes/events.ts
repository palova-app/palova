import { Router, Response, NextFunction } from 'express';
import { EventService } from '../services/event/event.service';
import { StripeService } from '../services/caisse/stripe.service';
import { MessagingService } from '../services/chat/messaging.service';
import { ClubPageService } from '../services/club/clubPage.service';
import { prisma } from '../db/prisma';
import { entryFeeCents } from '../services/tournament/registrationPayment';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { openSiteOnly } from '../middleware/closedSite';
import { EVENTS_ERROR_STATUS } from '../errors/statusTables/events';
import { routeErrorHandler } from '../errors/routeErrorHandler';

const router = Router();
const service = new EventService();
const messaging = new MessagingService();
const clubPageService = new ClubPageService();


function asString(v: unknown): string {
  if (typeof v === 'string') return v;
  if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
  return '';
}

const handleError = routeErrorHandler(EVENTS_ERROR_STATUS);

// Détail public d'un événement (pas d'auth ; le DRAFT est masqué par le service).
router.get('/:id', openSiteOnly('event'), async (req, res, next) => {
  try { res.json(await service.getById(asString(req.params.id))); }
  catch (err) { handleError(err, res, next); }
});

// Liste publique des inscrits (noms + avatar, jamais l'e-mail).
router.get('/:id/participants', openSiteOnly('event'), async (req, res, next) => {
  try { res.json(await service.listParticipants(asString(req.params.id))); }
  catch (err) { handleError(err, res, next); }
});

router.post('/:id/register', authMiddleware, openSiteOnly('event'), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.status(201).json(await service.register(asString(req.params.id), req.user!.id)); }
  catch (err) { handleError(err, res, next); }
});

router.delete('/:id/registration', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await service.cancelRegistration(asString(req.params.id), req.user!.id)); }
  catch (err) { handleError(err, res, next); }
});

// Canal de contact de l'organisateur, pour un inscrit. Lecture pure : cette route ne crée
// AUCUNE conversation — c'est le POST ci-dessous qui ouvre le DM, et lui seul.
router.get('/:id/organizer-contact', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await service.getOrganizerContact(asString(req.params.id), req.user!.id));
  } catch (err) { handleError(err, res, next); }
});

// Contacter l'organisateur : réservé aux inscrits, politique de l'organisateur re-vérifiée
// serveur, puis délégation intégrale à la messagerie (gardes DM souveraines : blocage,
// opt-out, rate-limit). Le userId de l'organisateur n'est jamais dans le payload public — il
// ne sort que via la conversation créée ici.
router.post('/:id/contact-organizer', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { organizerUserId, clubSlug } = await service.assertOrganizerDmAllowed(asString(req.params.id), req.user!.id);
    res.json(await messaging.getOrCreateConversation(req.user!.id, organizerUserId, clubSlug));
  } catch (err) { handleError(err, res, next); }
});

// Créer l'intent (paiement ou empreinte) pour une inscription DUE de l'appelant.
router.post('/:id/registrations/:regId/intent', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const regId = asString(req.params.regId);
    const reg = await prisma.eventRegistration.findUnique({
      where: { id: regId },
      select: {
        userId: true, status: true, paymentStatus: true, paymentDeadline: true,
        event: { select: { clubId: true, price: true, club: { select: { stripeAccountId: true } } } },
      },
    });
    if (!reg) return void res.status(404).json({ error: 'REGISTRATION_NOT_FOUND' });
    if (reg.userId !== req.user!.id) return void res.status(403).json({ error: 'UNAUTHORIZED' });
    if (reg.paymentStatus !== 'DUE') return void res.status(409).json({ error: 'NOT_PAYABLE' });

    // L'acceptation des CGV du club précède tout paiement CB (pattern confirmReservation).
    if (req.body?.cgvAccepted !== true) return void res.status(400).json({ error: 'CGV_NOT_ACCEPTED' });
    const cgvRevisionId = await clubPageService.resolveLegalRevision(reg.event.clubId, 'CGV');
    await prisma.eventRegistration.updateMany({
      where: { id: regId, cgvAcceptedAt: null },
      data: { cgvAcceptedAt: new Date(), cgvRevisionId },
    });

    const svc = new StripeService();
    const clubId = reg.event.clubId;
    if (reg.status === 'CONFIRMED') {
      const amountCents = entryFeeCents(reg.event.price);
      if (amountCents < 50) return void res.status(400).json({ error: 'AMOUNT_TOO_SMALL' });
      const r = await svc.createRegistrationPaymentIntent({ clubId, userId: req.user!.id, registrationId: regId, kind: 'event', amountCents, places: 1 });
      return void res.json({ ...r, type: 'payment', stripeAccountId: reg.event.club.stripeAccountId });
    }
    const r = await svc.createRegistrationSetupIntent({ clubId, userId: req.user!.id, registrationId: regId, kind: 'event' });
    return void res.json({ ...r, type: 'setup', stripeAccountId: reg.event.club.stripeAccountId });
  } catch (err) { handleError(err, res, next); }
});

// Confirmer le paiement côté client (le webhook le fait aussi ; idempotent).
// Passe par la variante ...FromClient, qui vérifie le PaymentIntent auprès de Stripe :
// l'entrée est ici entièrement choisie par l'appelant (regId d'URL + chaîne de body).
// `typeof === 'string'` et pas un simple test de vérité : `[]` est truthy et se réduisait
// en chaîne vide, faisant écrire un Payment sans identifiant Stripe exploitable.
router.post('/:id/registrations/:regId/confirm-payment', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { stripePaymentIntentId } = req.body;
    if (typeof stripePaymentIntentId !== 'string' || !stripePaymentIntentId) {
      return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    }
    res.json(await service.confirmRegistrationPaymentFromClient(
      asString(req.params.regId), req.user!.id, stripePaymentIntentId,
    ));
  } catch (err) { handleError(err, res, next); }
});

export default router;
