import { Router, Response, NextFunction } from 'express';
import { TournamentService } from '../services/tournament/tournament.service';
import { TournamentDrawService } from '../services/tournamentDraw/tournamentDraw.service';
import { StripeService } from '../services/caisse/stripe.service';
import { ParticipationService } from '../services/tournament/participation.service';
import { buildIcs, clubPlace } from '../email/agendaLinks';
import { clubAppUrl } from '../email/links';
import { MessagingService } from '../services/chat/messaging.service';
import { ClubPageService } from '../services/club/clubPage.service';
import { prisma } from '../db/prisma';
import { entryFeeCents } from '../services/tournament/registrationPayment';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { openSiteOnly } from '../middleware/closedSite';
import { TOURNAMENTS_ERROR_STATUS } from '../errors/statusTables/tournaments';
import { routeErrorHandler } from '../errors/routeErrorHandler';

const router = Router();
const service = new TournamentService();
const drawService = new TournamentDrawService();
const participation = new ParticipationService();
const messaging = new MessagingService();
const clubPageService = new ClubPageService();


function asString(v: unknown): string {
  if (typeof v === 'string') return v;
  if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
  return '';
}

const handleError = routeErrorHandler(TOURNAMENTS_ERROR_STATUS);

// Calendrier national : tournois à venir des clubs opt-in (public, pas d'auth).
// DOIT rester avant `/:id` pour ne pas être capturée comme un id.
router.get('/national', async (_req, res, next) => {
  try { res.json(await service.listNationalTournaments()); }
  catch (err) { handleError(err, res, next); }
});

// Détail public d'un tournoi (pas d'auth ; le DRAFT est masqué par le service).
router.get('/:id', openSiteOnly('tournament'), async (req, res, next) => {
  try { res.json(await service.getById(asString(req.params.id))); }
  catch (err) { handleError(err, res, next); }
});

// Liste publique des inscrits (noms seuls ; DRAFT masqué par le service). `optionalAuth` : quand
// le J/A cache les paires jusqu'au jour J, le lecteur connecté garde SA paire.
router.get('/:id/participants', openSiteOnly('tournament'), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await service.listParticipants(asString(req.params.id), req.user?.id ?? null)); }
  catch (err) { handleError(err, res, next); }
});

// Tableau public (fiche tournoi + écran TV) : noms seuls, visible ssi PUBLISHED
// × RUNNING/COMPLETED — la composition en cours renvoie 404 DRAW_NOT_AVAILABLE.
router.get('/:id/draw', openSiteOnly('tournament'), async (req, res, next) => {
  try { res.json(await drawService.getPublicDraw(asString(req.params.id))); }
  catch (err) { handleError(err, res, next); }
});

// « Mon match, mon terrain, mon heure » — le tableau vu par un inscrit, identifié par son
// compte. Distincte de `/draw` (anonyme, noms seuls) : rapprocher le lecteur de son binôme
// par les noms se tromperait sur deux homonymes du club.
router.get('/:id/my-draw', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await drawService.getMyDraw(asString(req.params.id), req.user!.id)); }
  catch (err) { handleError(err, res, next); }
});

router.post('/:id/register', authMiddleware, openSiteOnly('tournament'), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { partnerUserId } = req.body;
    if (!partnerUserId) return void res.status(400).json({ error: 'partnerUserId requis' });
    res.status(201).json(await service.register(asString(req.params.id), req.user!.id, asString(partnerUserId)));
  } catch (err) { handleError(err, res, next); }
});

router.patch('/:id/registration', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { partnerUserId } = req.body;
    if (!partnerUserId) return void res.status(400).json({ error: 'partnerUserId requis' });
    res.json(await service.changePartner(asString(req.params.id), req.user!.id, asString(partnerUserId)));
  } catch (err) { handleError(err, res, next); }
});

router.delete('/:id/registration', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await service.cancelRegistration(asString(req.params.id), req.user!.id)); }
  catch (err) { handleError(err, res, next); }
});

// « Vous venez toujours ? » : la réponse vaut pour la paire, l'un ou l'autre des joueurs la donne.
router.post('/:id/participation', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await participation.answer(asString(req.params.id), req.user!.id, req.body?.answer)); }
  catch (err) { handleError(err, res, next); }
});

// Fichier d'agenda des liens envoyés par mail (iPhone, Outlook…). Public comme la fiche :
// `debut` = l'heure de la paire convoquée, faute de quoi celle du tournoi.
router.get('/:id/agenda.ics', openSiteOnly('tournament'), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const t = await prisma.tournament.findFirst({
      where: { id: asString(req.params.id), status: 'PUBLISHED' },
      select: { id: true, name: true, startTime: true, endTime: true, club: { select: { name: true, slug: true, address: true, city: true } } },
    });
    if (!t) throw new Error('TOURNAMENT_NOT_FOUND');
    const own = new Date(asString(req.query.debut));
    const ics = buildIcs({
      id: t.id, name: t.name, startTime: Number.isNaN(own.getTime()) ? t.startTime : own, endTime: t.endTime,
      clubName: t.club.name, place: clubPlace(t.club),
      pageUrl: clubAppUrl(t.club.slug, `/tournois/${t.id}`),
    }, new Date());
    res.type('text/calendar; charset=utf-8').setHeader('Content-Disposition', 'attachment; filename="tournoi.ics"');
    res.send(ics);
  } catch (err) { handleError(err, res, next); }
});

// Canal de contact du J/A, pour un inscrit. Lecture pure : cette route ne crée AUCUNE
// conversation — c'est le POST ci-dessous qui ouvre le DM, et lui seul.
router.get('/:id/referee-contact', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await service.getRefereeContact(asString(req.params.id), req.user!.id));
  } catch (err) { handleError(err, res, next); }
});

// Contacter le J/A : réservé aux inscrits, politique du J/A re-vérifiée serveur, puis
// délégation intégrale à la messagerie (gardes DM souveraines : blocage, opt-out, rate-limit).
// Le userId du J/A n'est jamais dans le payload public — il ne sort que via la conversation.
router.post('/:id/contact-referee', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { refereeUserId, clubSlug } = await service.assertRefereeDmAllowed(asString(req.params.id), req.user!.id);
    res.json(await messaging.getOrCreateConversation(req.user!.id, refereeUserId, clubSlug));
  } catch (err) { handleError(err, res, next); }
});

// Créer l'intent (paiement ou empreinte) pour une inscription DUE de l'appelant.
router.post('/:id/registrations/:regId/intent', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const regId = asString(req.params.regId);
    const reg = await prisma.tournamentRegistration.findUnique({
      where: { id: regId },
      select: {
        captainUserId: true, status: true, paymentStatus: true, paymentDeadline: true,
        tournament: { select: { clubId: true, entryFee: true, club: { select: { stripeAccountId: true } } } },
      },
    });
    if (!reg) return void res.status(404).json({ error: 'REGISTRATION_NOT_FOUND' });
    if (reg.captainUserId !== req.user!.id) return void res.status(403).json({ error: 'UNAUTHORIZED' });
    if (reg.paymentStatus !== 'DUE') return void res.status(409).json({ error: 'NOT_PAYABLE' });

    // L'acceptation des CGV du club précède tout paiement CB (pattern confirmReservation).
    if (req.body?.cgvAccepted !== true) return void res.status(400).json({ error: 'CGV_NOT_ACCEPTED' });
    const cgvRevisionId = await clubPageService.resolveLegalRevision(reg.tournament.clubId, 'CGV');
    await prisma.tournamentRegistration.updateMany({
      where: { id: regId, cgvAcceptedAt: null },
      data: { cgvAcceptedAt: new Date(), cgvRevisionId },
    });

    const svc = new StripeService();
    const clubId = reg.tournament.clubId;
    if (reg.status === 'CONFIRMED') {
      const amountCents = entryFeeCents(reg.tournament.entryFee);
      if (amountCents < 50) return void res.status(400).json({ error: 'AMOUNT_TOO_SMALL' });
      const r = await svc.createRegistrationPaymentIntent({ clubId, userId: req.user!.id, registrationId: regId, kind: 'tournament', amountCents, places: 2 });
      return void res.json({ ...r, type: 'payment', stripeAccountId: reg.tournament.club.stripeAccountId });
    }
    const r = await svc.createRegistrationSetupIntent({ clubId, userId: req.user!.id, registrationId: regId, kind: 'tournament' });
    return void res.json({ ...r, type: 'setup', stripeAccountId: reg.tournament.club.stripeAccountId });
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
