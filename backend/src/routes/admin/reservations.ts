import { Router, Response, NextFunction } from 'express';
import { ClubScopedRequest } from '../../middleware/requireClubMember';
import { reservationService, clubService, refundService, asString, resolveMemberUserId, handleError, STATUSES, RESERVATION_TYPES } from './shared';

const router = Router({ mergeParams: true });

// --- Réservations ---

router.get('/reservations', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const date       = asString(req.query.date);
    const resourceId = asString(req.query.resourceId);
    const status     = asString(req.query.status);

    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return void res.status(400).json({ error: 'date doit être YYYY-MM-DD' });
    }
    if (status && !STATUSES.includes(status as typeof STATUSES[number])) {
      return void res.status(400).json({ error: 'status invalide' });
    }

    const result = await reservationService.listClubReservations({
      clubId:     req.membership!.clubId,
      date:       date || undefined,
      resourceId: resourceId || undefined,
      status:     (status || undefined) as typeof STATUSES[number] | undefined,
    });
    res.json(result);
  } catch (err) { handleError(err, res, next); }
});

/**
 * Un titulaire ou un joueur arrive soit par `userId`, soit sous la forme `{ newMember }` — un
 * membre créé au vol, ou un INVITÉ (nom + téléphone, sans email).
 * ⚠️ Point de passage UNIQUE des deux surfaces qui posent des gens sur un créneau (la
 * réservation isolée et la série) : la création de compte reste chez `clubService`, et le
 * service de réservation ne connaît que des userId. Deux copies dériveraient sur l'invité.
 */
export const resolvePlayerRef = async (clubId: string, entry: unknown): Promise<string | null> => {
  if (typeof entry === 'string') return entry || null;
  if (entry && typeof entry === 'object' && 'newMember' in (entry as Record<string, unknown>)) {
    const nm = ((entry as Record<string, unknown>).newMember ?? {}) as Record<string, unknown>;
    const madeUp = await clubService.createMember(clubId, {
      firstName: asString(nm.firstName),
      lastName:  asString(nm.lastName),
      email:     typeof nm.email === 'string' ? nm.email : undefined,
      phone:     typeof nm.phone === 'string' ? nm.phone : undefined,
    });
    return madeUp.userId;
  }
  return null;
};

router.post('/reservations', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { resourceId, date, startTime, endTime, title, memberUserId, price } = req.body;
    const type = asString(req.body.type);
    // ⚠️ `resourceIds` est la forme du jour, `resourceId` reste accepté — le planning pose un
    // créneau sur N terrains d'un geste (un tournoi sur 6 courts, c'était 6 saisies), et le
    // mono-terrain n'est que le cas à un élément.
    const resourceIds: string[] = Array.isArray(req.body.resourceIds)
      ? req.body.resourceIds.filter((v: unknown): v is string => typeof v === 'string' && !!v)
      : (typeof resourceId === 'string' && resourceId ? [resourceId] : []);
    if (resourceIds.length === 0) return void res.status(400).json({ error: 'resourceIds requis' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asString(date)))    return void res.status(400).json({ error: 'date doit être YYYY-MM-DD' });
    if (!/^\d{2}:\d{2}$/.test(asString(startTime)) || !/^\d{2}:\d{2}$/.test(asString(endTime))) {
      return void res.status(400).json({ error: 'heures HH:mm requises' });
    }
    if (!RESERVATION_TYPES.includes(type as typeof RESERVATION_TYPES[number])) {
      return void res.status(400).json({ error: 'type invalide' });
    }
    const toUserId = (entry: unknown) => resolvePlayerRef(req.membership!.clubId, entry);

    const holderId = await toUserId(
      req.body.holder ?? (typeof memberUserId === 'string' && memberUserId ? memberUserId : null),
    );
    const rawPlayers = Array.isArray(req.body.players) ? req.body.players : [];
    const playerUserIds = (await Promise.all(rawPlayers.map(toUserId))).filter((v): v is string => !!v);

    const created = await reservationService.adminCreateReservations({
      clubId:       req.membership!.clubId,
      resourceIds, date, startTime, endTime,
      type:         type as typeof RESERVATION_TYPES[number],
      title:        typeof title === 'string' ? title : undefined,
      notes:        typeof req.body.notes === 'string' ? req.body.notes : undefined,
      memberUserId: holderId ?? undefined,
      playerUserIds,
      notify:       req.body.notify !== false,
      // Simple ou double : relayé tel quel, le service valide.
      playFormat:   req.body.playFormat == null ? undefined : String(req.body.playFormat),
      // Ouvrir les places restantes dans la foulée. Le service est seul juge : il passe par
      // `setReservationVisibility`, donc par la garde de genre et le refige des parts.
      openMatch: (req.body.openMatch && typeof req.body.openMatch === 'object')
        ? {
            targetLevelMin: req.body.openMatch.targetLevelMin != null ? Number(req.body.openMatch.targetLevelMin) : null,
            targetLevelMax: req.body.openMatch.targetLevelMax != null ? Number(req.body.openMatch.targetLevelMax) : null,
            matchGender: req.body.openMatch.matchGender ?? null,
            competitive: req.body.openMatch.competitive === undefined ? undefined : Boolean(req.body.openMatch.competitive),
          }
        : undefined,
      price:        price !== undefined && price !== null ? Number(price) : undefined,
      free: (req.body.free && typeof req.body.free === 'object' && typeof req.body.free.reason === 'string')
        ? { reason: req.body.free.reason }
        : undefined,
      lessonParams: (req.body.lessonParams && typeof req.body.lessonParams === 'object')
        ? {
            coachId: asString(req.body.lessonParams.coachId),
            capacity: Number(req.body.lessonParams.capacity),
            lessonKind: req.body.lessonParams.lessonKind,
            allowSelfEnroll: Boolean(req.body.lessonParams.allowSelfEnroll),
          }
        : undefined,
    });
    // ⚠️ Rien de créé n'est PAS un succès : un 201 avec une liste vide se lirait « c'est fait »
    // au comptoir. Le 409 garde le statut historique du mono-terrain — mais il porte désormais
    // `skipped`, donc l'écran peut NOMMER qui occupe le créneau au lieu d'un refus nu.
    // ⚠️ La condition porte sur « rien n'a été créé », JAMAIS sur « il y a des sautés » : une
    // course dont l'occupant a disparu entre-temps ne remplit pas `skipped`, et le geste
    // repartait alors en 201 sans avoir rien posé ni rien dit.
    if (created.created.length === 0) {
      return void res.status(409).json({ error: 'SLOT_NOT_AVAILABLE', skipped: created.skipped });
    }
    res.status(201).json(created);
  } catch (err) { handleError(err, res, next); }
});

router.delete('/reservations/:id', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const cancelled = await reservationService.adminCancelReservation(
      asString(req.params.id), req.membership!.clubId,
    );
    res.json(cancelled);
  } catch (err) { handleError(err, res, next); }
});

// Change le type d'une réservation (Terrain/Coaching/Tournoi/Événement).
router.patch('/reservations/:id', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const type = asString(req.body.type);
    if (!RESERVATION_TYPES.includes(type as typeof RESERVATION_TYPES[number])) {
      return void res.status(400).json({ error: 'type invalide' });
    }
    const updated = await reservationService.setReservationType(
      asString(req.params.id), req.membership!.clubId, type as typeof RESERVATION_TYPES[number],
    );
    res.json(updated);
  } catch (err) { handleError(err, res, next); }
});

// Déplace une réservation (nouveau terrain et/ou horaire) — planning admin (drag & drop, modale).
router.patch('/reservations/:id/schedule', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { resourceId, date, startTime, endTime } = req.body;
    if (typeof resourceId !== 'string' || !resourceId)  return void res.status(400).json({ error: 'resourceId requis' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asString(date)))    return void res.status(400).json({ error: 'date doit être YYYY-MM-DD' });
    if (!/^\d{2}:\d{2}$/.test(asString(startTime)) || !/^\d{2}:\d{2}$/.test(asString(endTime))) {
      return void res.status(400).json({ error: 'heures HH:mm requises' });
    }
    const updated = await reservationService.adminRescheduleReservation({
      clubId: req.membership!.clubId,
      reservationId: asString(req.params.id),
      resourceId, date, startTime, endTime,
    });
    res.json(updated);
  } catch (err) { handleError(err, res, next); }
});

// (Ré)affecte le joueur d'une réservation (associer un joueur à l'encaissement).
// `memberUserId` (membre existant) OU `newMember` (créé à la volée, en un seul aller-retour).
router.patch('/reservations/:id/member', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const clubId = req.membership!.clubId;
    const { memberUserId, createdMember } = await resolveMemberUserId(clubId, req.body);
    if (!memberUserId) return void res.status(400).json({ error: 'memberUserId ou newMember requis' });
    const updated = await reservationService.assignReservationMember(asString(req.params.id), clubId, memberUserId);
    res.json({ ...updated, createdMember });
  } catch (err) { handleError(err, res, next); }
});

// Ajoute un membre comme participant (répartition du paiement par joueur).
// `memberUserId` (membre existant) OU `newMember` (créé à la volée, en un seul aller-retour).
router.post('/reservations/:id/participants', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const clubId = req.membership!.clubId;
    const { memberUserId, createdMember } = await resolveMemberUserId(clubId, req.body);
    if (!memberUserId) return void res.status(400).json({ error: 'memberUserId ou newMember requis' });
    const updated = await reservationService.addReservationParticipant(asString(req.params.id), clubId, memberUserId);
    res.json({ ...updated, createdMember });
  } catch (err) { handleError(err, res, next); }
});

// Retire un participant d'une réservation (recalcule les parts).
router.delete('/reservations/:id/participants/:participantId', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const updated = await reservationService.removeReservationParticipant(
      asString(req.params.id), req.membership!.clubId, asString(req.params.participantId),
    );
    res.json(updated);
  } catch (err) { handleError(err, res, next); }
});

// Remplace un participant par un autre membre, en une fois (recalcule les parts).
// `memberUserId` (membre existant) OU `newMember` (créé à la volée, en un seul aller-retour).
router.patch('/reservations/:id/participants/:participantId', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const clubId = req.membership!.clubId;
    const { memberUserId, createdMember } = await resolveMemberUserId(clubId, req.body);
    if (!memberUserId) return void res.status(400).json({ error: 'memberUserId ou newMember requis' });
    const updated = await reservationService.changeReservationParticipant(
      asString(req.params.id), clubId, asString(req.params.participantId), memberUserId,
    );
    res.json({ ...updated, createdMember });
  } catch (err) { handleError(err, res, next); }
});

// Balayage automatique (Caisse/Planning) : couvre par abonnement les places non réglées du jour.
router.post('/reservations/auto-apply-subscriptions', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { date } = req.body;
    const out = await reservationService.autoApplySubscriptionCoverage(
      req.membership!.clubId,
      typeof date === 'string' && date ? date : undefined,
    );
    res.json(out);
  } catch (err) { handleError(err, res, next); }
});

// Encaissement manuel sur une réservation (espèces/carte/ticket CE/carnet/porte-monnaie).
router.post('/reservations/:id/payments', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { amount, method, payerName, note, sourcePackageId, voucherRef, voucherIssuer, participantId, overShare } = req.body;
    const payment = await reservationService.addPayment({
      reservationId: asString(req.params.id),
      clubId: req.membership!.clubId,
      amount: Number(amount),
      method, payerName, note,
      sourcePackageId: typeof sourcePackageId === 'string' && sourcePackageId ? sourcePackageId : undefined,
      voucherRef:      typeof voucherRef === 'string' ? voucherRef : undefined,
      voucherIssuer:   typeof voucherIssuer === 'string' ? voucherIssuer : undefined,
      participantId:   typeof participantId === 'string' && participantId ? participantId : undefined,
      overShare:       overShare === true,
      createdByUserId: req.user!.id,
    });
    res.status(201).json(payment);
  } catch (err) { handleError(err, res, next); }
});

// Remboursement / correction d'un encaissement (total ou partiel).
router.post('/payments/:paymentId/refunds', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { amount, reason, method } = req.body;
    const refund = await refundService.refund({
      paymentId: asString(req.params.paymentId),
      clubId: req.membership!.clubId,
      amount: Number(amount),
      reason: typeof reason === 'string' ? reason : undefined,
      method: typeof method === 'string' ? method : undefined,
      createdByUserId: req.user!.id,
      // Geste du club : le frais de réservation en ligne est rendu si ce remboursement solde
      // le paiement (un geste partiel ne le rend pas — règle portée par RefundService).
      feeRefund: 'return',
    });
    res.status(201).json(refund);
  } catch (err) { handleError(err, res, next); }
});


export default router;
