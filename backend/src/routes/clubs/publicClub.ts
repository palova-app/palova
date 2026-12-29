import { Router, Request, Response, NextFunction } from 'express';
import { authMiddleware, optionalAuth, AuthRequest } from '../../middleware/auth';
import { openSiteOnly } from '../../middleware/closedSite';
import { clubSelfSignupOpen } from '../../utils/clubSignup';
import { lessonService } from '../../services/lesson/lesson.service';
import { SubscriptionBillingService } from '../../services/subscription/subscriptionBilling.service';
import { StripeService } from '../../services/caisse/stripe.service';
import { ensureActiveMembership } from '../../services/club/membership';
import { entryFeeCents, MIN_STRIPE_CENTS } from '../../services/tournament/registrationPayment';
import { planSellability, proratedPriceCents, toSellabilityShape } from '../../services/subscription/subscriptionPeriod';
import { SSEService } from '../../services/infra/sse.service';
import { assertRateLimit } from '../../services/infra/rateLimit';
import { prisma } from '../../db/prisma';
import { clubService, clubPageService, availabilityService, resourceService, AVAILABILITY_RATE_LIMIT_MAX, AVAILABILITY_RATE_LIMIT_WINDOW_SEC, announcementService, sponsorService, tournamentService, eventService, presentationService, preRegistrations, offerService, handleError, asString } from './shared';

const router = Router();

// Résolution d'un libellé de sous-domaine : slug actuel ({moved:false}) ou alias historique
// ({moved:true}), PLUS le verrou de publication ({published, insider, brand}).
// Préfixe `_` : slugify() ne produit jamais d'underscore → aucune collision avec un vrai slug.
// Déclarée en PREMIER pour ne pas être interceptée par les routes /:slug/*.
// `optionalAuth` : le layout serveur forwarde la session quand il y en a une, pour savoir si le
// lecteur est des nôtres — mais un visiteur anonyme doit obtenir une réponse, jamais un 401.
router.get('/_resolve/:slug', optionalAuth, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await clubService.resolveSlug(asString(req.params.slug), req.user?.id, !!req.demoView)); }
  catch (err) { handleError(err, res, next); }
});

// Auto-inscription : crée un club, l'auteur devient OWNER.
router.post('/', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // Phase pilote : on n'ouvre un club que sur demande. Le garde est ICI, pas seulement dans
    // l'écran — sinon l'URL reste ouverte à qui la connaît. Rouvrir = CLUB_SELF_SIGNUP=on.
    // Le chemin super-admin (`POST /api/platform/clubs`) n'est PAS concerné : c'est lui qui
    // sert la création à la demande.
    if (!clubSelfSignupOpen()) throw new Error('CLUB_SIGNUP_CLOSED');
    const { name, slug, address, city, timezone, siret, ownerPhone, acceptSaasTerms } = req.body;
    const club = await clubService.createClub({ ownerId: req.user!.id, name, slug, address, city, timezone, siret, ownerPhone, acceptSaasTerms });
    res.status(201).json(club);
  } catch (err) { handleError(err, res, next); }
});

// Annuaire public — filtres optionnels sport (key), city (ville ou région), q (nom),
// region (exact), dept (codes département CSV), lat/lng (tri par distance).
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const latRaw = asString(req.query.lat), lngRaw = asString(req.query.lng);
    const lat = latRaw ? Number(latRaw) : undefined;
    const lng = lngRaw ? Number(lngRaw) : undefined;
    const clubs = await clubService.listClubs({
      sport:  asString(req.query.sport) || undefined,
      city:   asString(req.query.city) || undefined,
      q:      asString(req.query.q) || undefined,
      region: asString(req.query.region) || undefined,
      dept: asString(req.query.dept) ? asString(req.query.dept).split(',').filter(Boolean) : undefined,
      lat: Number.isFinite(lat) ? lat : undefined,
      lng: Number.isFinite(lng) ? lng : undefined,
    });
    res.json(clubs);
  } catch (err) { handleError(err, res, next); }
});

// Disponibilités de tous les terrains du club pour une date+durée (vue planning).
// Endpoint public le plus martelé du backend (rush de minuit) : servi par le
// micro-cache TTL court + single-flight (availabilityCache) — la résolution
// slug→club vit dans le calcul mis en cache, un hit ne touche pas la base.
router.get('/:slug/availability', openSiteOnly('slug'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const date = asString(req.query.date);
    const duration = parseInt(asString(req.query.duration), 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return void res.status(400).json({ error: 'date doit être YYYY-MM-DD' });
    if (isNaN(duration) || duration <= 0 || duration > 240) return void res.status(400).json({ error: 'duration invalide' });

    await assertRateLimit('availability:get', req.ip || req.socket.remoteAddress || 'unknown', AVAILABILITY_RATE_LIMIT_MAX, AVAILABILITY_RATE_LIMIT_WINDOW_SEC);

    const clubSportId = req.query.clubSportId ? asString(req.query.clubSportId) : undefined;
    // Réponse déjà sérialisée et déjà étiquetée par le cache : sur un hit, ni JSON.stringify
    // ni hachage d'ETag (cf. getClubAvailabilityResponseBySlug). Poser l'ETag soi-même suffit
    // à ce qu'Express ne le recalcule pas — il ne le fabrique que s'il est absent.
    const { json, etag } = await availabilityService.getClubAvailabilityResponseBySlug(
      asString(req.params.slug), date, duration, clubSportId,
    );
    // `etag` doit être comparé SEULEMENT s'il existe des deux côtés : deux `undefined` sont
    // égaux, et un client sans en-tête recevrait alors un 304 avec un corps vide.
    const client = req.headers['if-none-match'];
    if (etag) res.set('ETag', etag);
    if (etag && client === etag) return void res.status(304).end();
    res.type('application/json').send(json);
  } catch (err) { handleError(err, res, next); }
});

// Flux SSE des disponibilités du club (grille Réserver en direct). Public comme
// la route availability ci-dessus et le flux par terrain /api/resources/:id/stream.
router.get('/:slug/availability/stream', openSiteOnly('slug'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const club = await prisma.club.findUnique({ where: { slug: asString(req.params.slug) }, select: { id: true, status: true } });
    if (!club || club.status !== 'ACTIVE') return void res.status(404).json({ error: 'CLUB_NOT_FOUND' });
    SSEService.getInstance().addClubClient(club.id, res);
  } catch (err) { handleError(err, res, next); }
});

// Auto-inscription du joueur connecté à un club (adhésion automatique, idempotente).
router.post('/:slug/join', authMiddleware, openSiteOnly('slug'), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const club = await prisma.club.findUnique({ where: { slug: asString(req.params.slug) }, select: { id: true, status: true } });
    if (!club || club.status !== 'ACTIVE') return void res.status(404).json({ error: 'CLUB_NOT_FOUND' });
    await clubService.ensureMembership(req.user!.id, club.id);
    res.status(201).json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

// NB : l'abonnement (fenêtre élargie) est un attribut de la fiche-membre, géré par
// le club (back-office, /:clubId/admin/members). Pas d'auto-abonnement côté joueur.

// Annonces publiées d'un club (mur d'annonces public).
router.get('/:slug/announcements', openSiteOnly('slug'), async (req, res, next) => {
  try { res.json(await announcementService.listPublic(asString(req.params.slug))); }
  catch (err) { handleError(err, res, next); }
});

// Sponsors actifs d'un club (affichage public).
router.get('/:slug/sponsors', async (req, res, next) => {
  try { res.json(await sponsorService.listPublic(asString(req.params.slug))); }
  catch (err) { handleError(err, res, next); }
});

// Galerie « Nos installations » de la vitrine /club : terrains actifs, avec ou sans fiche.
router.get('/:slug/resources', openSiteOnly('slug'), async (req, res, next) => {
  try { res.json(await resourceService.listPublicResources(asString(req.params.slug))); }
  catch (err) { handleError(err, res, next); }
});

// Présentation publique du club (page « Le club » + teaser Club-house).
router.get('/:slug/presentation', openSiteOnly('slug'), async (req, res, next) => {
  try { res.json(await presentationService.getPublic(asString(req.params.slug))); }
  catch (err) { handleError(err, res, next); }
});

// Formules du club (abonnements + carnets) — vide si le club n'a pas opté.
router.get('/:slug/offers', openSiteOnly('slug'), async (req, res, next) => {
  try { res.json(await offerService.listPublicOffers(asString(req.params.slug))); }
  catch (err) { handleError(err, res, next); }
});

const offerStripe = new StripeService();

// Achat en ligne d'une formule : PaymentIntent (auth requis, adhésion créée à la volée).
router.post('/:slug/offers/plans/:id/intent', authMiddleware, openSiteOnly('slug'), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const slug = asString(req.params.slug);
    const { id: clubId } = await ensureActiveMembership(slug, req.user!.id);
    const club = await prisma.club.findUnique({ where: { id: clubId }, select: { showOffersPublicly: true, stripeAccountId: true } });
    if (!club?.showOffersPublicly) return void res.status(404).json({ error: 'OFFER_NOT_FOUND' });
    const plan = await prisma.subscriptionPlan.findUnique({ where: { id: asString(req.params.id) } });
    if (!plan || plan.clubId !== clubId) return void res.status(404).json({ error: 'OFFER_NOT_FOUND' });

    const now = new Date();
    const shape = toSellabilityShape(plan);
    const { sellable } = planSellability(shape, now, { canSellOnline: true, channel: 'ONLINE' });
    // Cette route ne sait faire qu'un paiement unique ; le reconduit a la sienne (Task 11).
    if (!sellable || plan.billingMode !== 'ONE_OFF') return void res.status(404).json({ error: 'OFFER_NOT_FOUND' });

    // Prorata au même calcul que la caisse : sur une saison déjà entamée, l'acheteur ne
    // paie que le temps restant.
    const amountCents = proratedPriceCents(shape, shape.priceCents, now);
    if (amountCents < MIN_STRIPE_CENTS) return void res.status(400).json({ error: 'AMOUNT_TOO_SMALL' });
    // L'acceptation des CGV du club précède tout paiement CB (pattern confirmReservation).
    if (req.body?.cgvAccepted !== true) return void res.status(400).json({ error: 'CGV_NOT_ACCEPTED' });
    const cgvRevisionId = await clubPageService.resolveLegalRevision(clubId, 'CGV');
    const r = await offerStripe.createOfferPaymentIntent({
      clubId, userId: req.user!.id, kind: 'plan', offerId: plan.id, amountCents,
      cgvAcceptedAtIso: new Date().toISOString(),
      cgvRevisionId,
    });
    res.json({ ...r, type: 'payment', stripeAccountId: club.stripeAccountId });
  } catch (err) { handleError(err, res, next); }
});

/**
 * Offre RECONDUITE — les deux temps du parcours, que la route `/intent` ci-dessus ne sait pas
 * faire (elle ne connaît que le paiement unique) :
 *   1. `/setup`     : le joueur enregistre sa carte (rien n'est débité) ;
 *   2. `/subscribe` : on crée l'abonnement Stripe, qui prélève tout de suite puis chaque mois.
 * Faute de ces routes, une offre « reconduction automatique » était créable et VISIBLE en
 * vitrine, mais son achat répondait « offre introuvable ».
 */
async function loadRecurringPlan(slug: string, userId: string, planId: string) {
  const { id: clubId } = await ensureActiveMembership(slug, userId);
  const club = await prisma.club.findUnique({
    where: { id: clubId }, select: { showOffersPublicly: true, stripeAccountId: true },
  });
  if (!club?.showOffersPublicly) return null;
  const plan = await prisma.subscriptionPlan.findUnique({ where: { id: planId } });
  if (!plan || plan.clubId !== clubId || plan.billingMode !== 'RECURRING') return null;
  const { sellable } = planSellability(toSellabilityShape(plan), new Date(), { canSellOnline: true, channel: 'ONLINE' });
  if (!sellable) return null;
  return { clubId, plan, stripeAccountId: club.stripeAccountId };
}

router.post('/:slug/offers/plans/:id/setup', authMiddleware, openSiteOnly('slug'), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const found = await loadRecurringPlan(asString(req.params.slug), req.user!.id, asString(req.params.id));
    if (!found) return void res.status(404).json({ error: 'OFFER_NOT_FOUND' });
    const r = await offerStripe.createOfferSetupIntent({
      clubId: found.clubId, userId: req.user!.id, planId: found.plan.id,
    });
    res.json({ ...r, type: 'setup', stripeAccountId: found.stripeAccountId });
  } catch (err) { handleError(err, res, next); }
});

// Pré-inscription : une DEMANDE, sans paiement ni CGV — la vente a lieu au comptoir, une fois
// la demande acceptée par le club. ⚠️ Les routes « me » vivent ICI et pas dans me.ts : me.ts
// passe ses erreurs à next(err) sans table, donc tout refus métier y deviendrait un 500.
router.post('/:slug/offers/plans/:id/pre-register', authMiddleware, openSiteOnly('slug'), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.status(201).json(await preRegistrations.requestPlan(asString(req.params.slug), req.user!.id, asString(req.params.id), req.body?.comment ?? null)); }
  catch (err) { handleError(err, res, next); }
});
router.post('/:slug/offers/packages/:id/pre-register', authMiddleware, openSiteOnly('slug'), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.status(201).json(await preRegistrations.requestPackage(asString(req.params.slug), req.user!.id, asString(req.params.id), req.body?.comment ?? null)); }
  catch (err) { handleError(err, res, next); }
});
router.get('/:slug/me/pre-registrations', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await preRegistrations.listMine(asString(req.params.slug), req.user!.id)); }
  catch (err) { handleError(err, res, next); }
});
router.post('/:slug/me/pre-registrations/:id/cancel', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await preRegistrations.cancelMine(asString(req.params.slug), req.user!.id, asString(req.params.id))); }
  catch (err) { handleError(err, res, next); }
});

router.post('/:slug/offers/plans/:id/subscribe', authMiddleware, openSiteOnly('slug'), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const found = await loadRecurringPlan(asString(req.params.slug), req.user!.id, asString(req.params.id));
    if (!found) return void res.status(404).json({ error: 'OFFER_NOT_FOUND' });
    // L'acceptation des CGV du club précède tout engagement de paiement (même règle que
    // l'achat unique) — et ici l'engagement court sur plusieurs mois.
    if (req.body?.cgvAccepted !== true) return void res.status(400).json({ error: 'CGV_NOT_ACCEPTED' });

    // La carte doit être en place AVANT : `subscribe` refuse sinon (PAYMENT_METHOD_REQUIRED).
    const setupIntentId = req.body?.setupIntentId;
    if (typeof setupIntentId === 'string' && setupIntentId) {
      await offerStripe.attachCardFromSetupIntent(found.clubId, req.user!.id, setupIntentId);
    }
    res.json(await new SubscriptionBillingService().subscribe(found.clubId, req.user!.id, found.plan.id));
  } catch (err) { handleError(err, res, next); }
});

router.post('/:slug/offers/packages/:id/intent', authMiddleware, openSiteOnly('slug'), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const slug = asString(req.params.slug);
    const { id: clubId } = await ensureActiveMembership(slug, req.user!.id);
    const club = await prisma.club.findUnique({ where: { id: clubId }, select: { showOffersPublicly: true, stripeAccountId: true } });
    if (!club?.showOffersPublicly) return void res.status(404).json({ error: 'OFFER_NOT_FOUND' });
    const tpl = await prisma.packageTemplate.findUnique({ where: { id: asString(req.params.id) } });
    if (!tpl || tpl.clubId !== clubId || !tpl.isActive) return void res.status(404).json({ error: 'OFFER_NOT_FOUND' });
    const amountCents = entryFeeCents(tpl.price);
    if (amountCents < MIN_STRIPE_CENTS) return void res.status(400).json({ error: 'AMOUNT_TOO_SMALL' });
    // L'acceptation des CGV du club précède tout paiement CB (pattern confirmReservation).
    if (req.body?.cgvAccepted !== true) return void res.status(400).json({ error: 'CGV_NOT_ACCEPTED' });
    const cgvRevisionId = await clubPageService.resolveLegalRevision(clubId, 'CGV');
    const r = await offerStripe.createOfferPaymentIntent({
      clubId, userId: req.user!.id, kind: 'package', offerId: tpl.id, amountCents,
      cgvAcceptedAtIso: new Date().toISOString(),
      cgvRevisionId,
    });
    res.json({ ...r, type: 'payment', stripeAccountId: club.stripeAccountId });
  } catch (err) { handleError(err, res, next); }
});

// Confirmation client d'un achat d'offre (le webhook fait le même travail — idempotent).
router.post('/:slug/offers/confirm', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { stripePaymentIntentId } = req.body ?? {};
    if (!stripePaymentIntentId) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    res.json(await offerService.confirmFromClient(asString(req.params.slug), req.user!.id, asString(stripePaymentIntentId)));
  } catch (err) { handleError(err, res, next); }
});

// Tournois publiés d'un club (à venir).
router.get('/:slug/tournaments', openSiteOnly('slug'), async (req, res, next) => {
  try { res.json(await tournamentService.listPublicByClubSlug(asString(req.params.slug))); }
  catch (err) { handleError(err, res, next); }
});

// Animations publiées d'un club (à venir).
router.get('/:slug/events', openSiteOnly('slug'), async (req, res, next) => {
  try { res.json(await eventService.listPublicByClubSlug(asString(req.params.slug))); }
  catch (err) { handleError(err, res, next); }
});

// Séances publiées d'un club (allowSelfEnroll=true, à venir).
router.get('/:slug/lessons', openSiteOnly('slug'), async (req, res, next) => {
  try { res.json(await lessonService.listPublicByClubSlug(asString(req.params.slug))); }
  catch (err) { handleError(err, res, next); }
});

// Signal léger des facettes (coach, J/A) pour les entrées de menu — transverse aux deux espaces
// ci-dessous. Jamais 403 : ne bruite pas le menu. Remplace l'ancien GET /:slug/me/coach —
// deux facettes, un seul aller-retour.
router.get('/:slug/me/facets', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const club = await prisma.club.findUnique({ where: { slug: asString(req.params.slug) }, select: { id: true, status: true } });
    if (!club || club.status !== 'ACTIVE') return void res.json({ isCoach: false, isReferee: false, isOrganizer: false });
    const [coach, isReferee, isOrganizer] = await Promise.all([
      lessonService.resolveCoach(club.id, req.user!.id),
      tournamentService.resolveReferee(club.id, req.user!.id),
      eventService.resolveOrganizer(club.id, req.user!.id),
    ]);
    res.json({ isCoach: coach != null, isReferee, isOrganizer });
  } catch (err) { handleError(err, res, next); }
});

// --- Espace coach : le coach connecté voit et gère SES cours (gate = ligne Coach active, PAS un rôle) ---


export default router;
