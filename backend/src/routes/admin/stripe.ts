import { Router, Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { requireClubMember, ClubScopedRequest } from '../../middleware/requireClubMember';
import { prisma } from '../../db/prisma';
import { noShowChargeable } from '../../services/reservation/noShow';
import { StripeService } from '../../services/caisse/stripe.service';
import { notifyNoShowCharged } from '../../email/notifications';
import { reservationService, asString, handleError } from './shared';

const router = Router({ mergeParams: true });

// --- Stripe Connect ---
// Réservé au GÉRANT (OWNER) : gère le compte Stripe/bancaire du club — argent réel,
// même exigence que le checkout de facturation. Le router monte requireClubMember('STAFF') ;
// on renforce ici à OWNER route par route.
const stripeService = new StripeService();

router.post('/stripe/connect', requireClubMember('OWNER'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { refreshUrl, returnUrl } = req.body;
    if (!refreshUrl || !returnUrl) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    const url = await stripeService.createConnectedAccount(
      req.membership!.clubId,
      String(refreshUrl),
      String(returnUrl),
    );
    res.status(201).json({ url });
  } catch (err) { handleError(err, res, next); }
});

router.get('/stripe/status', requireClubMember('OWNER'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const stripeAccountStatus = await stripeService.syncAccountStatus(req.membership!.clubId);
    res.json({ stripeAccountStatus });
  } catch (err) { handleError(err, res, next); }
});

router.get('/stripe/login-link', requireClubMember('OWNER'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const url = await stripeService.createLoginLink(req.membership!.clubId);
    res.json({ url });
  } catch (err) { handleError(err, res, next); }
});

router.post('/stripe/disconnect', requireClubMember('OWNER'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    await stripeService.disconnectAccount(req.membership!.clubId);
    res.json({ ok: true });
  } catch (err) {
    // handleError ne porte que { error } ; on traite ce code à part pour transmettre le count.
    if ((err as Error).message === 'STRIPE_HAS_PENDING_ONLINE_PAYMENTS') {
      return void res.status(409).json({
        error: 'STRIPE_HAS_PENDING_ONLINE_PAYMENTS',
        count: (err as { count?: number }).count ?? 0,
      });
    }
    handleError(err, res, next);
  }
});

// Récidive : combien de fois l'organisateur de cette résa a déjà été facturé pour no-show
// au club, et quand — permet au staff de décider en connaissance de cause avant de débiter.
// La DÉTECTION : le tableau de bord ne parle que d'aujourd'hui, donc une absence d'hier était
// invisible pour toujours. Déclarée AVANT les routes `/reservations/:id/...` par lisibilité —
// aucun `GET /reservations/:id` n'existe, il n'y a pas d'ambiguïté de segment.
router.get('/reservations/no-show-backlog', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const days = Number(req.query.days);
    const backlog = await reservationService.noShowBacklog(
      req.membership!.clubId,
      Number.isFinite(days) && days > 0 ? Math.min(90, Math.floor(days)) : 14,
    );
    res.json(backlog);
  } catch (err) { handleError(err, res, next); }
});

router.get('/reservations/:id/no-show-preview', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const reservationId = asString(req.params.id);
    const reservation = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: {
        resource: { select: { clubId: true } },
        participants: { where: { isOrganizer: true }, select: { userId: true }, take: 1 },
      },
    });
    if (!reservation || reservation.resource.clubId !== req.membership!.clubId) {
      return void res.status(404).json({ error: 'RESERVATION_NOT_FOUND' });
    }
    const organizer = reservation.participants[0];
    if (!organizer) return void res.json({ previousCount: 0, lastChargedAt: null });

    const where = { clubId: req.membership!.clubId, noShow: true, participant: { userId: organizer.userId } };
    const previousCount = await prisma.payment.count({ where });
    const last = previousCount > 0
      ? await prisma.payment.findFirst({ where, orderBy: { createdAt: 'desc' }, select: { createdAt: true } })
      : null;

    res.json({ previousCount, lastChargedAt: last ? last.createdAt.toISOString() : null });
  } catch (err) { handleError(err, res, next); }
});

// ⚠️ Rang ADMIN, à l'inverse du reste du routeur (STAFF) : c'est le SEUL geste du back-office
// qui débite pour de vrai la carte enregistrée d'un joueur, sans qu'il ait rien à valider.
// Le bouton est masqué au même rang côté planning — pas de 403 silencieux.
router.post('/reservations/:id/no-show-charge', requireClubMember('ADMIN'), async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const reservationId = asString(req.params.id);
    const amount = Number(req.body?.amount);
    if (!amount || amount <= 0) return void res.status(400).json({ error: 'VALIDATION_ERROR' });

    const reservation = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: {
        resource: { select: { clubId: true, club: { select: { cancellationCutoffHours: true } } } },
        participants: { where: { isOrganizer: true }, select: { id: true, userId: true }, take: 1 },
      },
    });
    if (!reservation || reservation.resource.clubId !== req.membership!.clubId) {
      return void res.status(404).json({ error: 'RESERVATION_NOT_FOUND' });
    }

    // ⚠️ MÊME règle que le drapeau `canChargeNoShow` servi au club (`noShowChargeable`, source
    // unique) : la route ne testait AUCUN statut ni aucune date — elle acceptait de débiter un
    // créneau à venir, ou une réservation que le joueur avait annulée dans les temps. L'écran
    // seul ne ferme rien : c'est une carte bancaire qui est au bout.
    if (!noShowChargeable(reservation, reservation.resource.club.cancellationCutoffHours)) {
      return void res.status(409).json({ error: 'NO_SHOW_NOT_CHARGEABLE' });
    }

    const organizer = reservation.participants[0];
    if (!organizer) return void res.status(422).json({ error: 'NO_CARD_ON_FILE' });

    const amountCents = Math.round(amount * 100);

    // ⚠️ Plafond : on ne débite jamais plus que le RESTE DÛ sur le terrain, avec le calcul
    // du comptoir (`outstandingCourtCents`, partagé avec `addPayment`). Sans lui, la caisse
    // refusait au centime près un trop-perçu que ce débit laissait passer : n'importe quel
    // montant partait sur la carte du joueur. Terrain déjà soldé ⇒ plus rien à facturer.
    const remainingCents = await reservationService.outstandingCourtCents(reservationId, req.membership!.clubId);
    if (remainingCents <= 0 || amountCents > remainingCents) {
      return void res.status(409).json({ error: 'PAYMENT_EXCEEDS_RESERVATION_DUE', remainingCents });
    }

    // Clé d'idempotence : cf. `chargeNoShow`. Le « déjà débité » en absence sur CETTE résa
    // sépare deux requêtes concurrentes (même clé → un seul débit) d'un second débit
    // légitime posté après le premier (clé distincte → il passe).
    const alreadyAgg = await prisma.payment.aggregate({
      _sum: { amount: true },
      where: { reservationId, noShow: true },
    });
    const alreadyCents = Math.round(Number(alreadyAgg._sum.amount ?? 0) * 100);

    const piId = await stripeService.chargeNoShow({
      clubId: req.membership!.clubId,
      userId: organizer.userId,
      reservationId,
      amountCents,
      note: typeof req.body?.note === 'string' ? req.body.note : undefined,
      createdByUserId: req.user?.id,
      idempotencyKey: `noshow:${reservationId}:${alreadyCents}:${amountCents}`,
    });

    // Une clé rejouée renvoie le PaymentIntent DÉJÀ créé : sans ce garde-fou, la seconde
    // requête tenterait une 2ᵉ ligne de paiement pour un seul débit réel — refusée en P2002
    // par `@@unique(stripePaymentIntentId)`, donc illisible au comptoir.
    const already = await prisma.payment.findUnique({ where: { stripePaymentIntentId: piId } });
    if (already) return void res.json({ paymentId: already.id, stripePaymentIntentId: piId });

    const payment = await prisma.payment.create({
      data: {
        reservationId,
        participantId: organizer.id,
        clubId: req.membership!.clubId,
        amount: new Prisma.Decimal(amount),
        method: 'ONLINE',
        status: 'CAPTURED',
        stripePaymentIntentId: piId,
        stripePaymentMethodId: undefined,
        note: typeof req.body?.note === 'string' ? req.body.note : null,
        createdByUserId: req.user?.id ?? null,
        noShow: true,
      },
    });

    // Transparence : le joueur doit toujours savoir qu'il a été débité (best-effort, ne casse jamais le débit).
    notifyNoShowCharged(reservationId, organizer.userId, amountCents)
      .catch((err) => console.error('[admin] notification no-show échouée', err));

    res.status(201).json({ paymentId: payment.id, stripePaymentIntentId: piId });
  } catch (err) { handleError(err, res, next); }
});


export default router;
