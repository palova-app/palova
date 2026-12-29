import { Router, Response, NextFunction } from 'express';
import { ClubScopedRequest } from '../../middleware/requireClubMember';
import { BlockHost } from '../../services/reservation/courtBlock.service';
import { groupChatService } from '../../services/chat/groupChat.service';
import { eventService, courtBlockService, asString, handleError } from './shared';

const router = Router({ mergeParams: true });

// --- Events (animations : mêlées, stages, soirées…) ---

router.get('/events', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await eventService.listForAdmin(req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});
router.post('/events', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.status(201).json(await eventService.createEvent(req.membership!.clubId, req.body)); } catch (e) { handleError(e, res, next); }
});
router.get('/events/:id', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await eventService.getForAdmin(asString(req.params.id), req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});
router.patch('/events/:id', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await eventService.updateEvent(asString(req.params.id), req.membership!.clubId, req.body)); } catch (e) { handleError(e, res, next); }
});
router.delete('/events/:id', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { await eventService.deleteEvent(asString(req.params.id), req.membership!.clubId); res.json({ ok: true }); } catch (e) { handleError(e, res, next); }
});
router.patch('/events/:id/registrations/:regId', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await eventService.adminPromoteRegistration(asString(req.params.id), asString(req.params.regId), req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});
router.delete('/events/:id/registrations/:regId', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await eventService.adminRemoveRegistration(asString(req.params.id), asString(req.params.regId), req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});

// Interrupteur du groupe de chat post-clôture (staff) — event. Cf. GroupChatService.toggleEnabled ;
// désactiver après création ferme le groupe (jamais de réouverture).
router.post('/events/:id/group-chat/toggle', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const enabled = !!(req.body as { enabled?: unknown }).enabled;
    await groupChatService.toggleEnabled(req.membership!.clubId, 'event', asString(req.params.id), req.user!.id, enabled);
    res.json({ ok: true });
  } catch (e) { handleError(e, res, next); }
});

// --- Terrains bloqués par une épreuve (tournoi ou animation) ---
// Rang STAFF (défaut du routeur) : c'est le même que celui qui crée l'épreuve.
// ⚠️ UN seul jeu de gestionnaires pour les deux hôtes — deux copies dériveraient.

const HM_RE = /^\d{2}:\d{2}$/;

/** Valide et normalise le corps commun de PUT et de free-conflicts. */
function readBlockInput(body: unknown): { resourceIds: string[]; fromHm: string; toHm: string } | null {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!Array.isArray(b.resourceIds) || b.resourceIds.some((x) => typeof x !== 'string' || !x)) return null;
  if (typeof b.fromHm !== 'string' || !HM_RE.test(b.fromHm)) return null;
  if (typeof b.toHm !== 'string' || !HM_RE.test(b.toHm)) return null;
  return { resourceIds: b.resourceIds as string[], fromHm: b.fromHm, toHm: b.toHm };
}

const courtBlockRoutes = (kind: BlockHost['kind'], segment: 'tournaments' | 'events') => {
  const host = (id: string): BlockHost => ({ kind, id } as BlockHost);

  router.get(`/${segment}/:id/courts`, async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
    try {
      res.json(await courtBlockService.listCourtBlocks(req.membership!.clubId, host(asString(req.params.id))));
    } catch (err) { handleError(err, res, next); }
  });

  router.put(`/${segment}/:id/courts`, async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
    try {
      const input = readBlockInput(req.body);
      if (!input) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
      res.json(await courtBlockService.setCourtBlocks(req.membership!.clubId, host(asString(req.params.id)), input));
    } catch (err) { handleError(err, res, next); }
  });

  router.delete(`/${segment}/:id/courts`, async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
    try {
      res.json(await courtBlockService.releaseCourtBlocks(req.membership!.clubId, host(asString(req.params.id))));
    } catch (err) { handleError(err, res, next); }
  });

  router.post(`/${segment}/:id/courts/free-conflicts`, async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
    try {
      const input = readBlockInput(req.body);
      const ids = (req.body ?? {}).reservationIds;
      if (!input) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
      if (!Array.isArray(ids) || ids.some((x: unknown) => typeof x !== 'string' || !x)) {
        return void res.status(400).json({ error: 'VALIDATION_ERROR' });
      }
      res.json(await courtBlockService.freeConflicts(req.membership!.clubId, host(asString(req.params.id)), ids as string[], input));
    } catch (err) { handleError(err, res, next); }
  });
};

courtBlockRoutes('tournament', 'tournaments');
courtBlockRoutes('event', 'events');

// --- Séries d'animations récurrentes (mêlée hebdo…) ---
router.post('/event-series', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    // ⚠️ Cette route recompose son corps champ par champ (les autres routes d'event passent
    // `req.body` en bloc) : tout champ absent d'ICI est jeté silencieusement. Ajouter un champ
    // à CreateEventSeriesInput impose de l'ajouter à la déstructuration ET à l'appel ci-dessous.
    const { name, kind, description, capacity, price, memberOnly, requirePrepayment, clubSportId, organizerUserId } = req.body;
    const { weekday, startLocal, durationMin, deadlineLeadMinutes, startDate, endDate, status, excludedPeriods } = req.body;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asString(startDate)) || !/^\d{4}-\d{2}-\d{2}$/.test(asString(endDate))) {
      return void res.status(400).json({ error: 'dates doivent être YYYY-MM-DD' });
    }
    if (!/^\d{2}:\d{2}$/.test(asString(startLocal))) return void res.status(400).json({ error: 'startLocal doit être HH:mm' });
    if (!Number.isInteger(Number(weekday)) || !Number.isInteger(Number(durationMin)) || !Number.isInteger(Number(deadlineLeadMinutes))) {
      return void res.status(400).json({ error: 'weekday/durationMin/deadlineLeadMinutes invalides' });
    }
    const created = await eventService.adminCreateSeries(req.membership!.clubId, {
      name, kind, description, capacity, price, memberOnly, requirePrepayment, clubSportId, organizerUserId,
      weekday: Number(weekday), startLocal: asString(startLocal), durationMin: Number(durationMin),
      deadlineLeadMinutes: Number(deadlineLeadMinutes), startDate: asString(startDate), endDate: asString(endDate),
      status: status === 'DRAFT' ? 'DRAFT' : 'PUBLISHED',
      excludedPeriods: Array.isArray(excludedPeriods) ? excludedPeriods : undefined,
    });
    res.status(201).json(created);
  } catch (err) { handleError(err, res, next); }
});
router.get('/event-series/:id', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await eventService.adminGetSeriesDetail(asString(req.params.id), req.membership!.clubId)); } catch (err) { handleError(err, res, next); }
});
router.post('/event-series/:id/extend', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const endDate = asString(req.body.endDate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(endDate)) return void res.status(400).json({ error: 'endDate doit être YYYY-MM-DD' });
    res.json(await eventService.adminExtendSeries(asString(req.params.id), req.membership!.clubId, endDate));
  } catch (err) { handleError(err, res, next); }
});
router.post('/event-series/:id/exclude', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const start = asString(req.body.start);
    const end = asString(req.body.end);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) {
      return void res.status(400).json({ error: 'start/end doivent être YYYY-MM-DD' });
    }
    res.json(await eventService.adminAddExclusionPeriod(asString(req.params.id), req.membership!.clubId, { start, end }));
  } catch (err) { handleError(err, res, next); }
});
router.put('/event-series/:id/courts', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const input = readBlockInput(req.body);
    if (!input) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    res.json(await courtBlockService.setSeriesCourtBlocks(req.membership!.clubId, asString(req.params.id), input));
  } catch (err) { handleError(err, res, next); }
});
router.delete('/event-series/:id', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await eventService.adminCancelSeries(asString(req.params.id), req.membership!.clubId)); } catch (err) { handleError(err, res, next); }
});


export default router;
