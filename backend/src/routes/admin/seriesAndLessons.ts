import { Router, Response, NextFunction } from 'express';
import { ReservationType } from '@prisma/client';
import { ClubScopedRequest } from '../../middleware/requireClubMember';
import type { SeriesFreq, SeriesEnd } from '../../services/reservation/recurrence';
import { lessonService } from '../../services/lesson/lesson.service';
import { reservationService, clubService, coachService, asString, resolveMemberUserId, handleError, RESERVATION_TYPES } from './shared';
import { resolvePlayerRef } from './reservations';

const router = Router({ mergeParams: true });

// --- Coachs (lecture seule : le statut coach se gère depuis /members/:userId/coach) ---
router.get('/coaches', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await coachService.listAdmin(req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});

// --- Vivier des juges-arbitres (lecture seule : la facette se gère depuis /members/:userId/referee) ---
// Volontairement laissée à STAFF (garde globale du routeur) : peupler le picker de J/A fait partie
// de l'édition d'un tournoi, elle-même ouverte au STAFF. Seule l'attribution de la facette est ADMIN+.
router.get('/referees', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await clubService.listReferees(req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});

// --- Vivier des organisateurs d'events (lecture seule ; la facette se gère depuis /members/:userId/organizer) ---
// Même arbitrage que /referees : laissée à STAFF, puisque peupler le picker fait partie de
// l'édition d'un event, elle-même ouverte au STAFF. Seule l'attribution de la facette est ADMIN+.
router.get('/organizers', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await clubService.listOrganizers(req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});

// --- Séries récurrentes (tous types) ---
router.post('/reservation-series', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const { resourceId, title, weekday, startLocal, durationMin, startDate, endDate, excludedPeriods } = req.body;
    const { coachId, capacity, lessonKind, allowSelfEnroll, enrollmentMode } = req.body;
    const type = asString(req.body.type);
    if (typeof resourceId !== 'string' || !resourceId) return void res.status(400).json({ error: 'resourceId requis' });
    if (!RESERVATION_TYPES.includes(type as typeof RESERVATION_TYPES[number])) return void res.status(400).json({ error: 'type invalide' });
    const endCount = req.body.endCount != null ? Number(req.body.endCount) : undefined;
    // ⚠️ Une fin par NOMBRE de séances n'a pas de date de fin à fournir : l'exiger quand même
    // obligerait l'écran à en inventer une, que le serveur écraserait ensuite.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asString(startDate))) {
      return void res.status(400).json({ error: 'dates doivent être YYYY-MM-DD' });
    }
    if (endCount == null && !/^\d{4}-\d{2}-\d{2}$/.test(asString(endDate))) {
      return void res.status(400).json({ error: 'dates doivent être YYYY-MM-DD' });
    }
    if (!/^\d{2}:\d{2}$/.test(asString(startLocal))) return void res.status(400).json({ error: 'startLocal doit être HH:mm' });
    if (!Number.isInteger(Number(durationMin))) {
      return void res.status(400).json({ error: 'durationMin invalide' });
    }
    const weekdays = Array.isArray(req.body.weekdays)
      ? req.body.weekdays.map(Number).filter((n: number) => Number.isInteger(n))
      : undefined;
    // Le jour de semaine reste exigé quand aucune liste n'est passée : c'est la forme des
    // appelants historiques, et le moteur a besoin d'au moins un jour en WEEKLY.
    if (!weekdays?.length && !Number.isInteger(Number(weekday))) {
      return void res.status(400).json({ error: 'weekday/weekdays invalides' });
    }
    const holderId = await resolvePlayerRef(req.membership!.clubId, req.body.holder ?? null);
    const created = await reservationService.adminCreateSeries({
      clubId: req.membership!.clubId,
      resourceId,
      type: type as ReservationType,
      title: typeof title === 'string' ? title : undefined,
      weekday: Number(weekday) || (weekdays?.[0] ?? 1),
      startLocal: asString(startLocal),
      durationMin: Number(durationMin),
      startDate: asString(startDate),
      endDate: asString(endDate),
      freq: req.body.freq as SeriesFreq | undefined,
      weekdays,
      endCount,
      skipDates: Array.isArray(req.body.skipDates) ? req.body.skipDates.map(String) : undefined,
      // La « location fixe à l’année » : un titulaire, un prix, une note — reportés sur chaque
      // séance. Avant, chaque séance naissait sans personne et à 0 €, donc invisible à la caisse.
      memberUserId: holderId ?? undefined,
      price: req.body.price !== undefined && req.body.price !== null ? Number(req.body.price) : undefined,
      free: (req.body.free && typeof req.body.free === 'object' && typeof req.body.free.reason === 'string')
        ? { reason: req.body.free.reason }
        : undefined,
      notes: typeof req.body.notes === 'string' ? req.body.notes : undefined,
      excludedPeriods: Array.isArray(excludedPeriods) ? excludedPeriods : undefined,
      lessonParams: coachId
        ? {
            coachId: asString(coachId),
            capacity: Number(capacity),
            lessonKind,
            allowSelfEnroll: Boolean(allowSelfEnroll),
            enrollmentMode,
          }
        : undefined,
    });
    res.status(201).json(created);
  } catch (err) { handleError(err, res, next); }
});


// L'APERÇU d'une série : ce qu'elle va produire, date par date, sans rien écrire.
// ⚠️ Il remplace l'`alert()` d'après-coup (« 3 ignorée(s) ») qui ne disait ni lesquelles ni
// pourquoi : le club lit, décoche, et seulement ensuite crée.
// ⚠️ Le plan est passé TEL QUEL au service, qui est seul juge de sa validité (`VALIDATION_ERROR`,
// `SERIES_TOO_LONG`, tous deux déjà dans ERROR_STATUS) — revalider ici ferait un second juge.
router.post('/reservation-series/preview', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const resourceId = asString(req.body.resourceId);
    if (!resourceId) return void res.status(400).json({ error: 'VALIDATION_ERROR' });
    const p = (req.body.plan ?? {}) as Record<string, unknown>;
    const preview = await reservationService.adminPreviewSeries({
      clubId: req.membership!.clubId,
      resourceId,
      plan: {
        freq: p.freq as SeriesFreq,
        weekdays: Array.isArray(p.weekdays) ? p.weekdays.map(Number) : undefined,
        startLocal: asString(p.startLocal),
        durationMin: Number(p.durationMin),
        startDate: asString(p.startDate),
        end: p.end as SeriesEnd,
        excludedPeriods: Array.isArray(p.excludedPeriods) ? p.excludedPeriods : undefined,
        skipDates: Array.isArray(p.skipDates) ? p.skipDates.map(String) : undefined,
      },
    });
    res.json(preview);
  } catch (err) { handleError(err, res, next); }
});
router.get('/reservation-series/:id', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await reservationService.adminGetSeriesDetail(asString(req.params.id), req.membership!.clubId)); } catch (err) { handleError(err, res, next); }
});

router.post('/reservation-series/:id/exclude', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const start = asString(req.body.start);
    const end = asString(req.body.end);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) {
      return void res.status(400).json({ error: 'start/end doivent être YYYY-MM-DD' });
    }
    res.json(await reservationService.adminAddExclusionPeriod(asString(req.params.id), req.membership!.clubId, { start, end }));
  } catch (err) { handleError(err, res, next); }
});

router.delete('/reservation-series/:id', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await reservationService.adminCancelSeries(asString(req.params.id), req.membership!.clubId));
  } catch (err) { handleError(err, res, next); }
});

// --- Cours : élèves ---
router.get('/lessons/:id/students', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await lessonService.listStudents(asString(req.params.id), req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});
// `userId` (élève existant) OU `newMember` (créé à la volée, en un seul aller-retour).
router.post('/lessons/:id/students', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const clubId = req.membership!.clubId;
    const { memberUserId, createdMember } = await resolveMemberUserId(clubId, { memberUserId: req.body.userId, newMember: req.body.newMember });
    if (!memberUserId) return void res.status(400).json({ error: 'userId ou newMember requis' });
    const enrolled = await lessonService.adminEnrollStudent(asString(req.params.id), memberUserId, clubId);
    res.status(201).json({ ...enrolled, createdMember });
  } catch (e) { handleError(e, res, next); }
});
router.patch('/lessons/:id/students/:enrollId', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await lessonService.adminPromoteStudent(asString(req.params.id), asString(req.params.enrollId), req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});
router.delete('/lessons/:id/students/:enrollId', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try { res.json(await lessonService.adminRemoveStudent(asString(req.params.id), asString(req.params.enrollId), req.membership!.clubId)); } catch (e) { handleError(e, res, next); }
});

// Change le coach d'un cours existant (les élèves inscrits ne bougent pas).
router.patch('/lessons/:id', async (req: ClubScopedRequest, res: Response, next: NextFunction) => {
  try {
    const coachId = asString(req.body.coachId);
    if (!coachId) return void res.status(400).json({ error: 'coachId requis' });
    res.json(await lessonService.adminSetCoach(asString(req.params.id), req.membership!.clubId, coachId));
  } catch (e) { handleError(e, res, next); }
});


export default router;
