import { processWaitlists } from '../services/waitlist/waitlist.service';
import { cronOnce } from './cronLock';
import { prisma } from '../db/prisma';
import { SSEService } from '../services/infra/sse.service';
import { MatchService } from '../services/match/match.service';
import { HOLD_EXPIRY_MINUTES } from '../services/reservation/holdWindow';
import { releaseHoldLock } from '../services/reservation/holdLock';
import { TournamentService } from '../services/tournament/tournament.service';
import { EventService } from '../services/event/event.service';
import { OpenMatchService } from '../services/match/openMatch.service';
import { MatchAlertService } from '../services/alert/matchAlert.service';
import { SlotAlertService } from '../services/alert/slotAlert.service';
import { invalidateClubAvailability } from '../services/reservation/availabilityCache';
import { purgeSupportAttachments } from '../services/platform/supportAttachment';
import { purgeOrphanChatImages } from '../services/chat/chatImageJanitor';
import { reportError } from '../observability/reportError';
import { accessControl } from '../services/access/accessControl.service';

const matchService = new MatchService();
const matchAlertService = new MatchAlertService();
const slotAlertService = new SlotAlertService();

/**
 * Annule les holds PENDING expirés : passage CANCELLED, verrou Redis libéré,
 * SSE slot_released, et purge du micro-cache de disponibilités des clubs touchés.
 */
export async function releaseExpiredHolds(now: Date): Promise<void> {
  const expiredBefore = new Date(now.getTime() - HOLD_EXPIRY_MINUTES * 60 * 1000);

  const expired = await prisma.reservation.findMany({
    where: { status: 'PENDING', waitlistRequestId: null, createdAt: { lt: expiredBefore } },
    select: {
      id: true, resourceId: true, startTime: true, endTime: true,
      resource: { select: { clubId: true } },
    },
  });
  if (expired.length === 0) return;

  await prisma.reservation.updateMany({
    where: { id: { in: expired.map((r) => r.id) } },
    data:  { status: 'CANCELLED', cancelledAt: new Date() },
  });

  // Invalidation AVANT le broadcast (invariant `publishSlotChange`) : un client qui
  // refetch en réaction à l'événement doit trouver le cache déjà purgé.
  for (const clubId of new Set(expired.map((r) => r.resource.clubId))) {
    invalidateClubAvailability(clubId);
  }

  await Promise.all(
    expired.map(async (r) => {
      // ⚠️ Jamais la clé à la main : le verrou couvre l'intervalle depuis que les créneaux
      // peuvent se chevaucher (cf. holdLock.ts). Une clé recopiée ici ne libérerait rien.
      await releaseHoldLock(r.resourceId, r.startTime, r.endTime);
      const event = {
        type:          'slot_released' as const,
        resourceId:    r.resourceId,
        reservationId: r.id,
        startTime:     r.startTime.toISOString(),
        endTime:       r.endTime.toISOString(),
      };
      SSEService.getInstance().broadcast(r.resourceId, event);
      SSEService.getInstance().broadcastClub(r.resource.clubId, event);
    }),
  );

  console.log(`[cleanup] ${expired.length} réservation(s) PENDING expirée(s) annulées`);
}

export async function releaseExpiredRegistrations(now: Date): Promise<void> {
  const tournamentSvc = new TournamentService();
  const eventSvc = new EventService();
  const openMatchSvc = new OpenMatchService();
  const [tRegs, eRegs, parts] = await Promise.all([
    prisma.tournamentRegistration.findMany({ where: { status: 'CONFIRMED', paymentStatus: 'DUE', paymentDeadline: { lt: now } }, select: { id: true } }),
    prisma.eventRegistration.findMany({ where: { status: 'CONFIRMED', paymentStatus: 'DUE', paymentDeadline: { lt: now } }, select: { id: true } }),
    // Places de parties ouvertes tenues pour un règlement en ligne jamais abouti.
    prisma.reservationParticipant.findMany({ where: { paymentStatus: 'DUE', paymentDeadline: { lt: now } }, select: { id: true } }),
  ]);
  for (const r of tRegs) await tournamentSvc.releaseExpiredRegistration(r.id);
  for (const r of eRegs) await eventSvc.releaseExpiredRegistration(r.id);
  for (const p of parts) await openMatchSvc.releaseExpiredParticipant(p.id);
  if (tRegs.length + eRegs.length + parts.length > 0) console.log(`[cleanup] ${tRegs.length + eRegs.length + parts.length} inscription(s)/tenue(s) DUE expirée(s) libérée(s)`);
}

export function startCleanupJob(): void {
  cronOnce('cleanup:holds', 50, '* * * * *', async () => {
    await releaseExpiredHolds(new Date());
    try { await processWaitlists(); }
    catch (err) { reportError(err, { source: 'cleanup:waitlists' }); }

    try {
      const finalized = await matchService.autoValidateDue(new Date());
      if (finalized > 0) console.log(`[match] ${finalized} match(s) auto-validé(s)`);
    } catch (err) {
      reportError(err, { source: 'cleanup:autoValidateDue' });
    }

    try {
      await releaseExpiredRegistrations(new Date());
    } catch (err) {
      reportError(err, { source: 'cleanup:releaseExpiredRegistrations' });
    }

    try {
      const purged = await matchAlertService.purgeExpired();
      if (purged > 0) console.log(`[cleanup] ${purged} alerte(s) de partie expirée(s) purgée(s)`);
    } catch (err) {
      reportError(err, { source: 'cleanup:purgeExpiredAlerts' });
    }

    try {
      const purgedHits = await matchAlertService.purgeStaleHits();
      if (purgedHits > 0) console.log(`[cleanup] ${purgedHits} hit(s) d'alerte obsolète(s) purgé(s)`);
    } catch (err) {
      reportError(err, { source: 'cleanup:purgeStaleAlertHits' });
    }

    try {
      const purged = await slotAlertService.purgeExpired();
      if (purged > 0) console.log(`[cleanup] ${purged} alerte(s) de créneau expirée(s) purgée(s)`);
    } catch (err) {
      reportError(err, { source: 'cleanup:purgeExpiredSlotAlerts' });
    }

    try {
      const purgedHits = await slotAlertService.purgeStaleHits();
      if (purgedHits > 0) console.log(`[cleanup] ${purgedHits} trace(s) d'alerte de créneau purgée(s)`);
    } catch (err) {
      reportError(err, { source: 'cleanup:purgeStaleSlotAlertHits' });
    }
  });

  // Code de porte : à part du reste, une serrure lente ne doit pas retarder les autres reprises.
  cronOnce('cleanup:access', 50, '* * * * *', async () => { await accessControl.sweep(); });

  // Purge quotidienne des pièces jointes support (>365 j) : un balayage de dossier n'a
  // aucune raison de tourner à la minute comme le reste du nettoyage.
  cronOnce('cleanup:pieces-jointes', 3600, '45 4 * * *', async () => {
    const purged = await purgeSupportAttachments(new Date());
    if (purged > 0) console.log(`[cleanup] ${purged} pièce(s) jointe(s) support purgée(s)`);
  }, { timezone: 'Europe/Paris' });

  // Photos de chat devenues orphelines (message supprimé en cascade avec sa réservation, sa
  // conversation ou son groupe : la ligne part, le fichier restait pour toujours).
  // Même créneau nocturne, décalé pour ne pas empiler deux balayages de dossier.
  cronOnce('cleanup:photos-chat', 3600, '55 4 * * *', async () => {
    try {
      const { deleted, scanned } = await purgeOrphanChatImages(new Date());
      if (deleted > 0) console.log(`[cleanup] ${deleted} photo(s) de chat orpheline(s) purgée(s) sur ${scanned} examinée(s)`);
    } catch (err) {
      reportError(err, { source: 'cleanup:purgeOrphanChatImages' });
    }
  }, { timezone: 'Europe/Paris' });

  console.log('[cleanup] Job de nettoyage démarré (toutes les minutes + purges de fichiers 04h45/04h55)');
}
