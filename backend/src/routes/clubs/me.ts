import { Router, Response, NextFunction } from 'express';
import { authMiddleware, AuthRequest } from '../../middleware/auth';
import { StripeService } from '../../services/caisse/stripe.service';
import { prisma } from '../../db/prisma';
import { clubService, packageService, reservationService, subscriptionService, paymentMethodService, paymentHistoryService, handleError, asString } from './shared';

const router = Router();

// Adhésion du joueur connecté à ce club (licence / statut / date d'adhésion).
router.get('/:slug/me/membership', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await clubService.getMyMembership(asString(req.params.slug), req.user!.id)); }
  catch (err) { handleError(err, res, next); }
});

// Le joueur renseigne / corrige sa propre licence (n° adhérent) pour ce club.
router.patch('/:slug/me/membership', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { membershipNo } = req.body;
    res.json(await clubService.setMyMembership(asString(req.params.slug), req.user!.id, asString(membershipNo)));
  } catch (err) { handleError(err, res, next); }
});

// Soldes prépayés (carnets / porte-monnaie) du joueur connecté sur ce club.
router.get('/:slug/me/packages', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await packageService.listMyPackagesBySlug(asString(req.params.slug), req.user!.id)); }
  catch (err) { handleError(err, res, next); }
});

// Abonnements actifs du joueur connecté sur ce club.
router.get('/:slug/me/subscriptions', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await subscriptionService.listMySubscriptionsBySlug(asString(req.params.slug), req.user!.id)); }
  catch (e) { handleError(e, res, next); }
});

/**
 * Arrêt d'un abonnement par l'abonné LUI-MÊME (art. L215-1-1 : un contrat souscrit en ligne
 * doit pouvoir être résilié en ligne aussi simplement).
 *
 * `canForce: false` — un joueur ne franchit jamais son engagement de sa propre initiative.
 * En revanche, si l'avis de reconduction n'a pas été envoyé dans les délais, `cancelFloor`
 * a DÉJÀ été ramenée à l'instant présent par la passe de sortie libre : la borne tombe
 * d'elle-même, sans geste du club.
 */
router.post('/:slug/me/subscriptions/:id/cancel', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const club = await prisma.club.findUnique({ where: { slug: asString(req.params.slug) }, select: { id: true, status: true } });
    if (!club || club.status !== 'ACTIVE') return void res.status(404).json({ error: 'CLUB_NOT_FOUND' });
    const cancelAt = new Date(req.body?.cancelAt);
    if (isNaN(cancelAt.getTime())) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    res.json(await subscriptionService.scheduleCancel(asString(req.params.id), club.id, {
      cancelAt, actorUserId: req.user!.id, canForce: false, requireUserId: req.user!.id,
    }));
  } catch (e) { handleError(e, res, next); }
});

// État des quotas de réservation du joueur connecté sur ce club (compteur « 3/5 »).
router.get('/:slug/me/quota-status', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await reservationService.getMyQuotaStatus(asString(req.params.slug), req.user!.id)); }
  catch (err) { handleError(err, res, next); }
});

// Le club a-t-il déjà une carte enregistrée pour le joueur (empreinte no-show) ?
router.get('/:slug/me/card-status', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await clubService.getMyCardStatus(asString(req.params.slug), req.user!.id)); }
  catch (err) { handleError(err, res, next); }
});

// Carte enregistrée du joueur (marque + 4 chiffres + expiration).
router.get('/:slug/me/payment-method', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await paymentMethodService.getMyPaymentMethod(asString(req.params.slug), req.user!.id)); }
  catch (err) { handleError(err, res, next); }
});

// Retrait de la carte enregistrée du joueur.
router.delete('/:slug/me/payment-method', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await paymentMethodService.removeMyPaymentMethod(asString(req.params.slug), req.user!.id)); }
  catch (err) { handleError(err, res, next); }
});

// Enregistrer / remplacer sa carte depuis le profil, temps 1 : le SetupIntent.
// ⚠️ Le geste n'est PAS un achat — aucune CGV à accepter ici, contrairement à `/subscribe`.
router.post('/:slug/me/payment-method/setup-intent', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const club = await prisma.club.findUnique({
      where: { slug: asString(req.params.slug) }, select: { id: true, stripeAccountId: true },
    });
    if (!club) return void res.status(404).json({ error: 'CLUB_NOT_FOUND' });
    const r = await new StripeService().createPaymentMethodSetupIntent({ clubId: club.id, userId: req.user!.id });
    res.json({ ...r, type: 'setup', stripeAccountId: club.stripeAccountId });
  } catch (err) { handleError(err, res, next); }
});

// Temps 2 : attacher la carte. `attachCardFromSetupIntent` revérifie TOUT chez Stripe (statut
// du SetupIntent et appartenance au Customer de l'appelant), puis repointe les abonnements
// reconduits et détache l'ancienne carte.
router.post('/:slug/me/payment-method/confirm', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const setupIntentId = req.body?.stripeSetupIntentId;
    if (typeof setupIntentId !== 'string' || !setupIntentId) {
      return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    }
    const club = await prisma.club.findUnique({
      where: { slug: asString(req.params.slug) }, select: { id: true },
    });
    if (!club) return void res.status(404).json({ error: 'CLUB_NOT_FOUND' });
    await new StripeService().attachCardFromSetupIntent(club.id, req.user!.id, setupIntentId);
    res.json({ ok: true });
  } catch (err) { handleError(err, res, next); }
});

// Historique des paiements du joueur sur ce club.
router.get('/:slug/me/payments', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await paymentHistoryService.listMyPaymentsBySlug(asString(req.params.slug), req.user!.id)); }
  catch (err) { handleError(err, res, next); }
});

// Bilan V/D + série du joueur connecté sur ce club (padel par défaut) — pour la carte « Mon niveau ».
router.get('/:slug/me/match-stats', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const sport = typeof req.query.sport === 'string' ? req.query.sport : undefined;
    res.json(await clubService.myClubMatchStats(asString(req.params.slug), req.user!.id, sport));
  } catch (err) { handleError(err, res, next); }
});


export default router;
