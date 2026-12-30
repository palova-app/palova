import { Router, Response, NextFunction } from 'express';
import { ReservationService } from '../services/reservation/reservation.service';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { openSiteOnly } from '../middleware/closedSite';
import { MatchService } from '../services/match/match.service';
import { accessControl } from '../services/access/accessControl.service';
import { matchError } from './matches';
import { RESERVATIONS_ERROR_STATUS } from '../errors/statusTables/reservations';
import { routeErrorHandler } from '../errors/routeErrorHandler';

const router = Router();
const reservationService = new ReservationService();
const matchService = new MatchService();


function asString(v: unknown): string {
  if (typeof v === 'string') return v;
  if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
  return '';
}

const handleError = routeErrorHandler(RESERVATIONS_ERROR_STATUS);

router.post('/hold', authMiddleware, openSiteOnly('resource', (req) => req.body?.resourceId), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { resourceId, startTime, endTime, partnerUserIds, visibility, targetLevelMin, targetLevelMax } = req.body;
    if (!resourceId || !startTime || !endTime) {
      return void res.status(400).json({ error: 'resourceId, startTime, endTime requis' });
    }
    if (visibility !== undefined && visibility !== 'PRIVATE' && visibility !== 'PUBLIC') {
      return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    }
    if (partnerUserIds !== undefined && (!Array.isArray(partnerUserIds) || partnerUserIds.some((id: unknown) => typeof id !== 'string'))) {
      return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    }
    // Validate optional level range: each must be in [0,8], and min <= max if both provided.
    if (targetLevelMin !== undefined && targetLevelMin !== null) {
      if (typeof targetLevelMin !== 'number' || targetLevelMin < 0 || targetLevelMin > 8) {
        return void res.status(400).json({ error: 'VALIDATION_ERROR' });
      }
    }
    if (targetLevelMax !== undefined && targetLevelMax !== null) {
      if (typeof targetLevelMax !== 'number' || targetLevelMax < 0 || targetLevelMax > 8) {
        return void res.status(400).json({ error: 'VALIDATION_ERROR' });
      }
    }
    if (targetLevelMin !== undefined && targetLevelMin !== null && targetLevelMax !== undefined && targetLevelMax !== null) {
      if (targetLevelMin > targetLevelMax) {
        return void res.status(400).json({ error: 'VALIDATION_ERROR' });
      }
    }
    const reservation = await reservationService.holdSlot({
      resourceId, userId: req.user!.id,
      startTime: new Date(startTime),
      endTime:   new Date(endTime),
      partnerUserIds, visibility,
      targetLevelMin: (targetLevelMin !== undefined && targetLevelMin !== null) ? Number(targetLevelMin) : null,
      targetLevelMax: (targetLevelMax !== undefined && targetLevelMax !== null) ? Number(targetLevelMax) : null,
    });
    res.status(201).json(reservation);
  } catch (err) { handleError(err, res, next); }
});

router.post('/:id/confirm', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // Source de paiement prépayée : carnet (packageId) OU abonnement (subscriptionId).
    // Les deux exemptent l'exigence de paiement en ligne côté service ; on relaie donc
    // aussi subscriptionId (jusqu'ici perdu → « Confirmer avec mon abonnement » échouait
    // en ONLINE_PAYMENT_REQUIRED sur un club qui impose le paiement en ligne).
    const packageId = req.body?.paymentSource?.packageId;
    const subscriptionId = req.body?.paymentSource?.subscriptionId;
    // `scope` : 'full' = régler tout le terrain, sinon la part. Toute autre valeur (y compris
    // un objet ou un tableau) retombe sur la part — jamais de coercition vers 'full', qui
    // débiterait quatre fois plus que demandé.
    const scope = req.body?.paymentSource?.scope === 'full' ? 'full' as const : 'share' as const;
    const paymentSource =
      typeof packageId === 'string' && packageId ? { packageId, scope }
      : typeof subscriptionId === 'string' && subscriptionId ? { subscriptionId }
      : undefined;
    const confirmed = await reservationService.confirmReservation(
      asString(req.params.id), req.user!.id,
      {
        paymentSource,
        stripePaymentIntentId: typeof req.body?.stripePaymentIntentId === 'string' ? req.body.stripePaymentIntentId : undefined,
        stripeSetupIntentId:   typeof req.body?.stripeSetupIntentId   === 'string' ? req.body.stripeSetupIntentId   : undefined,
        cgvAccepted:           req.body?.cgvAccepted === true,
      },
    );
    res.json(confirmed);
  } catch (err) { handleError(err, res, next); }
});

router.post('/:id/setup', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { partnerUserIds, visibility, targetLevelMin, targetLevelMax, teams, slots, competitive, matchGender, playFormat } = req.body ?? {};
    // Validation alignée sur /hold : on rejette (400) au lieu de coercer silencieusement.
    if (visibility !== undefined && visibility !== 'PRIVATE' && visibility !== 'PUBLIC') {
      return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    }
    if (matchGender !== undefined && matchGender !== null && matchGender !== 'WOMEN' && matchGender !== 'MIXED') {
      return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    }
    if (partnerUserIds !== undefined && (!Array.isArray(partnerUserIds) || partnerUserIds.some((id: unknown) => typeof id !== 'string'))) {
      return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    }
    if (targetLevelMin !== undefined && targetLevelMin !== null) {
      if (typeof targetLevelMin !== 'number' || targetLevelMin < 0 || targetLevelMin > 8) {
        return void res.status(400).json({ error: 'VALIDATION_ERROR' });
      }
    }
    if (targetLevelMax !== undefined && targetLevelMax !== null) {
      if (typeof targetLevelMax !== 'number' || targetLevelMax < 0 || targetLevelMax > 8) {
        return void res.status(400).json({ error: 'VALIDATION_ERROR' });
      }
    }
    if (targetLevelMin !== undefined && targetLevelMin !== null && targetLevelMax !== undefined && targetLevelMax !== null) {
      if (targetLevelMin > targetLevelMax) {
        return void res.status(400).json({ error: 'VALIDATION_ERROR' });
      }
    }
    const updated = await reservationService.applyHoldSetup(asString(req.params.id), req.user!.id, {
      partnerUserIds,
      visibility,
      targetLevelMin: targetLevelMin === undefined ? undefined : (targetLevelMin === null ? null : Number(targetLevelMin)),
      targetLevelMax: targetLevelMax === undefined ? undefined : (targetLevelMax === null ? null : Number(targetLevelMax)),
      // Répartition équipes + places G/D proposée à la création : best-effort côté service
      // (entrées inconnues/invalides ignorées, jamais d'échec de confirmation).
      teams: typeof teams === 'object' && teams !== null ? teams as Record<string, number> : undefined,
      slots: typeof slots === 'object' && slots !== null ? slots as Record<string, number> : undefined,
      competitive: typeof competitive === 'boolean' ? competitive : undefined,
      matchGender: matchGender === undefined ? undefined : (matchGender === null ? null : matchGender),
      // Simple ou double : relayé tel quel, le SERVICE valide (sport à choix, court non « single »).
      playFormat: playFormat === undefined ? undefined : String(playFormat),
    });
    res.json(updated);
  } catch (err) { handleError(err, res, next); }
});

// Bascule de visibilité (transformer une résa confirmée en partie ouverte, ou refermer).
// Owner-only ; validation calquée sur /setup. Aucune mutation de participants.
router.post('/:id/visibility', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { visibility, targetLevelMin, targetLevelMax, competitive, matchGender } = req.body ?? {};
    if (visibility !== 'PRIVATE' && visibility !== 'PUBLIC') {
      return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    }
    if (matchGender !== undefined && matchGender !== null && matchGender !== 'WOMEN' && matchGender !== 'MIXED') {
      return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    }
    if (targetLevelMin !== undefined && targetLevelMin !== null) {
      if (typeof targetLevelMin !== 'number' || targetLevelMin < 0 || targetLevelMin > 8) {
        return void res.status(400).json({ error: 'VALIDATION_ERROR' });
      }
    }
    if (targetLevelMax !== undefined && targetLevelMax !== null) {
      if (typeof targetLevelMax !== 'number' || targetLevelMax < 0 || targetLevelMax > 8) {
        return void res.status(400).json({ error: 'VALIDATION_ERROR' });
      }
    }
    if (targetLevelMin != null && targetLevelMax != null && targetLevelMin > targetLevelMax) {
      return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    }
    const updated = await reservationService.setReservationVisibility(asString(req.params.id), req.user!.id, {
      visibility,
      targetLevelMin: targetLevelMin === undefined ? undefined : (targetLevelMin === null ? null : Number(targetLevelMin)),
      targetLevelMax: targetLevelMax === undefined ? undefined : (targetLevelMax === null ? null : Number(targetLevelMax)),
      competitive: typeof competitive === 'boolean' ? competitive : undefined,
      matchGender: matchGender === undefined ? undefined : (matchGender === null ? null : matchGender),
    });
    res.json(updated);
  } catch (err) { handleError(err, res, next); }
});

router.delete('/:id', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const cancelled = await reservationService.cancelReservation(asString(req.params.id), req.user!.id);
    res.json(cancelled);
  } catch (err) { handleError(err, res, next); }
});

// Code de la porte. Le droit est jugé par `viewsFor` : pour qui n'est pas de la réservation,
// la réponse est la même que « pas de code », sans dire si elle existe.
router.get('/:id/access', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = asString(req.params.id);
    res.json({ access: (await accessControl.viewsFor([id], req.user!.id))[id] ?? null });
  } catch (err) { handleError(err, res, next); }
});

// Joueurs d'une réservation (organisateur uniquement) : lecture.
router.get('/:id/players', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await reservationService.getOwnReservationPlayers(asString(req.params.id), req.user!.id));
  } catch (err) { handleError(err, res, next); }
});

// Ajoute un membre du club à sa partie (répartit les parts).
router.post('/:id/players', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const memberUserId = asString(req.body?.memberUserId);
    if (!memberUserId) return void res.status(400).json({ error: 'memberUserId requis' });
    // Place visée (tap sur un « + » du mini-terrain). Sur une partie genrée, c'est elle qui est
    // jugée — d'où sa transmission au service plutôt qu'un second appel d'épinglage.
    const { team, slot } = (req.body ?? {}) as { team?: unknown; slot?: unknown };
    if (team !== undefined && team !== 1 && team !== 2) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    if (slot !== undefined && (!Number.isInteger(slot) || (slot as number) < 0)) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    res.json(await reservationService.addOwnReservationParticipant(
      asString(req.params.id), req.user!.id, memberUserId,
      { team: team as 1 | 2 | undefined, slot: slot as number | undefined },
    ));
  } catch (err) { handleError(err, res, next); }
});

// Retire un joueur de sa partie (recalcule les parts).
router.delete('/:id/players/:participantId', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await reservationService.removeOwnReservationParticipant(asString(req.params.id), req.user!.id, asString(req.params.participantId)));
  } catch (err) { handleError(err, res, next); }
});

// Réorganise les équipes (+ places G/D) d'une partie padel (propriétaire uniquement).
router.post('/:id/teams', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const body = req.body as { teams?: Record<string, number>; slots?: Record<string, number> };
    res.json(await reservationService.setReservationTeams(asString(req.params.id), req.user!.id, body.teams ?? {}, body.slots));
  }
  catch (err) { handleError(err, res, next); }
});

// « Je change de côté » : un PARTICIPANT déplace sa propre place dans son équipe (place libre,
// ou échange avec son partenaire). Ne change jamais d'équipe — cf. /:id/teams pour cela, qui
// reste réservé au propriétaire.
router.post('/:id/my-slot', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { slot } = req.body as { slot?: unknown };
    res.json(await reservationService.setMyReservationSlot(asString(req.params.id), req.user!.id, Number(slot)));
  }
  catch (err) { handleError(err, res, next); }
});

// Saisie du résultat d'un match depuis une réservation de terrain.
router.post('/:id/match', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { teams, sets, competitive } = req.body;
    const match = await matchService.createFromReservation(asString(req.params.id), req.user!.id, { teams, sets, competitive, now: new Date() });
    res.status(201).json({ id: match.id, status: match.status });
  } catch (err) { matchError(err, res, next); }
});

export default router;
