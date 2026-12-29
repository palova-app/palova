import { Router, Request, Response, NextFunction } from 'express';
import { authMiddleware, optionalAuth, AuthRequest } from '../../middleware/auth';
import { isClosedFor } from '../../middleware/closedSite';
import { StripeService } from '../../services/caisse/stripe.service';
import { iconService } from '../../services/cards/icon.service';
import { capacityFor } from '../../utils/courtType';
import { payableCents, shareDivisor } from '../../services/match/matchShares';
import { prisma } from '../../db/prisma';
import { clubService, clubPageService, handleError, asString } from './shared';

const router = Router();

// Icône PWA du club (référencée par le manifest) — public, PNG, repli Palova.
// og.png : carte de marque 1200×630 (image Open Graph des pages club), même endpoint.
router.get('/:slug/icon/:file', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const file = asString(req.params.file);
    const slug = asString(req.params.slug);
    let filePath: string | null;
    if (file === 'og.png') {
      filePath = await iconService.getClubOgCardPath(slug);
    } else {
      const m = file.match(/^([a-z0-9-]+)\.png$/);
      filePath = m ? await iconService.getClubIconPath(slug, m[1]) : null;
    }
    if (!filePath) { res.status(404).json({ error: 'Icône introuvable' }); return; }
    res.sendFile(filePath, { headers: { 'Cache-Control': 'public, max-age=86400' } });
  } catch (err) { handleError(err, res, next); }
});

// Créer un PaymentIntent ou SetupIntent pour un joueur (paiement/empreinte à la réservation).
router.post('/:slug/stripe/intent', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { reservationId, type, payShare, cgvAccepted } = req.body;
    if (!reservationId || !['payment', 'setup'].includes(type as string)) {
      return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    }
    const club = await prisma.club.findUnique({ where: { slug: asString(req.params.slug) } });
    if (!club) return void res.status(404).json({ error: 'CLUB_NOT_FOUND' });

    const reservation = await prisma.reservation.findUnique({
      where: { id: asString(reservationId) },
      select: {
        totalPrice: true, playFormat: true,
        userId: true, status: true, cgvAcceptedAt: true,
        resource: {
          select: {
            clubId: true,
            attributes: true,
            clubSport: { select: { sport: { select: { key: true, soldWhole: true } } } },
          },
        },
      },
    });
    if (!reservation) return void res.status(404).json({ error: 'RESERVATION_NOT_FOUND' });
    // Organisateur OU participant de cette réservation, mais SEULEMENT pour payer (type='payment').
    // Un joueur qui a rejoint une partie ouverte doit pouvoir régler SA part : sans cette
    // ouverture, un club qui exige la CB est contourné par toute partie ouverte (il n'y a de
    // chemin de paiement que pour celui qui a réservé).
    // L'empreinte bancaire (type='setup') reste réservée à l'organisateur : le webhook
    // setup_intent.succeeded résout TOUJOURS reservation.userId pour savoir à qui attribuer la
    // carte enregistrée — laisser un participant poser SA carte l'enregistrerait comme moyen de
    // paiement par défaut de l'organisateur, alors qu'elle appartient au Customer Stripe du
    // participant et serait inutilisable pour un débit off-session contre l'organisateur.
    const participant = type === 'payment'
      ? await prisma.reservationParticipant.findUnique({
          where: { reservationId_userId: { reservationId: asString(reservationId), userId: req.user!.id } },
          select: { id: true, isOrganizer: true, share: true },
        })
      : null;
    if (reservation.userId !== req.user!.id && !participant) {
      return void res.status(403).json({ error: 'UNAUTHORIZED' });
    }
    // ⚠️ Le contrôle inter-tenant RESTE : il ne protège pas du même risque. Sans lui, on crée
    // sur le compte Stripe du club A un PaymentIntent qui référence une réservation du club B.
    if (reservation.resource.clubId !== club.id) {
      return void res.status(403).json({ error: 'CLUB_MISMATCH' });
    }

    // Persist the organizer's explicit consent before Stripe can deliver its webhook.
    if (reservation.userId === req.user!.id && reservation.status === 'PENDING'
      && cgvAccepted === true && !reservation.cgvAcceptedAt) {
      const cgvRevisionId = await clubPageService.resolveLegalRevision(club.id, 'CGV');
      await prisma.reservation.updateMany({
        where: { id: asString(reservationId), userId: req.user!.id, status: 'PENDING', cgvAcceptedAt: null },
        data: { cgvAcceptedAt: new Date(), cgvRevisionId },
      });
    }

    const svc = new StripeService();
    if (type === 'payment') {
      // Un PARTICIPANT non-organisateur règle exactement sa part telle qu'elle est gelée en
      // base — pas un recalcul, qui serait une troisième source de vérité.
      // L'ORGANISATEUR garde le comportement historique (total ÷ capacité) : sa part en base
      // vaut le terrain entier tant que personne ne l'a rejoint, alors que « payer ma part »
      // encaisse son quart et laisse le reste dû au club.
      const format = (reservation.resource.attributes as { format?: string } | null)?.format;
      const sportKey = reservation.resource.clubSport.sport.key;
      const capacity = capacityFor(sportKey, format, reservation.playFormat);
      const totalCents = Math.round(Number(reservation.totalPrice) * 100);
      const estParticipantSimple = !!participant && !participant.isOrganizer;
      let shareCents = estParticipantSimple
        ? Math.round(Number(participant!.share) * 100)
        // Loué en entier (simulateur de golf) : la « part » de l'organisateur est le tout.
        : Math.round(totalCents / shareDivisor(reservation.resource.clubSport.sport.soldWhole, capacity));
      // ⚠️ Un participant qui rejoint ne doit jamais plus que le reste dû du terrain — même
      // règle que `joinOpenMatch` (payableCents) et `mapReservation` (caisse). Sans ce plafond,
      // la fiche « rejoindre » annonce le reste dû (ex. 5 €, terrain en partie réglé) mais ce
      // formulaire facturait la part nominale figée (10 €) : le trop-perçu que ce chantier
      // existe pour empêcher, resté ouvert sur le seul chemin CB.
      // ⚠️ …et jamais plus que ce qu'il reste dû sur SA PROPRE place. Le plafond du terrain ne
      // suffit pas : un abonnement (posé au join depuis le 2026-08-17), un carnet ou un premier
      // règlement partiel éteignent SA part sans solder le terrain — il restait alors 28,50 € de
      // marge sur le terrain, et ce formulaire lui refacturait ses 9,50 € déjà couverts.
      if (estParticipantSimple) {
        const net = (a: { _sum: { amount: unknown; refundedAmount: unknown } }) =>
          Math.round(Number(a._sum.amount ?? 0) * 100) - Math.round(Number(a._sum.refundedAmount ?? 0) * 100);
        const [courtAgg, placeAgg] = await Promise.all([
          prisma.payment.aggregate({
            where: { reservationId: asString(reservationId) },
            _sum: { amount: true, refundedAmount: true },
          }),
          prisma.payment.aggregate({
            where: { participantId: participant!.id },
            _sum: { amount: true, refundedAmount: true },
          }),
        ]);
        const remainingDueCents = Math.max(0, totalCents - net(courtAgg));
        shareCents = payableCents(shareCents - net(placeAgg), remainingDueCents);
      }
      const amountCents = payShare ? shareCents : totalCents;
      if (amountCents < 50) return void res.status(400).json({ error: 'AMOUNT_TOO_SMALL' }); // minimum Stripe : 0,50 €
      const result = await svc.createPaymentIntent({
        clubId: club.id, userId: req.user!.id, reservationId: asString(reservationId), amountCents,
        participantId: estParticipantSimple ? participant!.id : undefined,
        // Frais de réservation en ligne : une place pour une part, toutes les places pour le
        // terrain entier (une seule si vendu en entier, type golf).
        places: payShare ? 1 : shareDivisor(reservation.resource.clubSport.sport.soldWhole, capacity),
      });
      return void res.json({ ...result, type: 'payment', stripeAccountId: club.stripeAccountId });
    } else {
      const result = await svc.createSetupIntent({
        clubId: club.id, userId: req.user!.id, reservationId: asString(reservationId),
      });
      return void res.json({ ...result, type: 'setup', stripeAccountId: club.stripeAccountId });
    }
  } catch (err) { handleError(err, res, next); }
});

// Détail public d'un club par slug. Reste servi quand le site est fermé (l'écran de connexion et
// les pages légales en ont besoin), mais sans les terrains ni leurs prix.
router.get('/:slug', optionalAuth, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const slug = asString(req.params.slug);
    const club = await clubService.getClubBySlug(slug);
    if (club.sitePublished === false && await isClosedFor('slug', slug, req.user?.id)) {
      return void res.json({ ...club, clubSports: club.clubSports.map((cs) => ({ ...cs, resources: [] })) });
    }
    res.json(club);
  } catch (err) { handleError(err, res, next); }
});


export default router;
