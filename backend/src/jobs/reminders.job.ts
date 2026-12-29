import { cronOnce } from './cronLock';
import { prisma } from '../db/prisma';
import {
  notifyReservationReminder,
  notifyMatchResultPrompt,
  notifyTournamentDeadlineReminder,
  notifyEventDeadlineReminder,
  notifyTournamentUpcomingReminder,
  notifyParticipationRequest,
  notifyEventUpcomingReminder,
  notifySubscriptionRenewalNotice,
} from '../email/notifications';
import { matchService } from '../services/match/match.service';
import { RENEWAL_NOTICE_LEAD_DAYS, COVERING_STATUSES } from '../services/subscription/subscriptionPeriod';
import { reportError } from '../observability/reportError';
import { groupChatService } from '../services/chat/groupChat.service';

// Idempotency by design: each reservation falls into a window's narrow [lead−period, lead] slice
// for exactly one 15-min job run, so it's reminded once per window.
// Note: a missed job run (e.g. server restart spanning the slice) may skip that reminder —
// reminders are best-effort. This avoids relying on the Notification row for dedup
// (which wouldn't exist if a user muted the in-app channel for REMINDERS).
//
// Coupling note: REMINDER_PERIOD_MIN drives both the cron cadence and the query slice width.
// They must remain equal: if the cron fires late (event-loop lag, clock skew) the slices
// of consecutive runs won't be contiguous and a reservation could fall through the gap.
// This is an accepted best-effort trade-off — the constant must match the actual cron period.

export const REMINDER_WINDOWS = [
  { key: 'J-1' as const, leadMin: 1440 },
  { key: 'H-2' as const, leadMin: 120 },
];
// « Vous venez toujours ? » : à J-6, puis à J-3 aux paires sans réponse.
export const PARTICIPATION_WINDOWS = [
  { key: 'J-6' as const, leadMin: 6 * 1440 },
  { key: 'J-3' as const, leadMin: 3 * 1440 },
];
export const REMINDER_PERIOD_MIN = 15;

// Rappel de clôture d'inscription (tournoi/event) : une seule fenêtre J-1, découplée de
// REMINDER_WINDOWS (qui ne concerne que le jour J) pour pouvoir évoluer indépendamment.
export const DEADLINE_REMINDER_LEAD_MIN = 1440;

// Invitation à saisir le résultat : lead 15 min après la fin du match (le temps de sortir
// du terrain). Tranche = [now − (lead + période), now − lead] = [-30min, -15min].
export const RESULT_PROMPT_LEAD_MIN = 15;

// Groupe de chat post-clôture : profondeur de rattrapage.
// ⚠️ Cette passe NE suit PAS la logique de tranche des rappels ci-dessus, et c'est délibéré :
// un rappel manqué est sans conséquence, un groupe manqué est DÉFINITIF (aucune passe
// ultérieure ne le rattrapait, et l'interrupteur admin ne fait qu'activer `groupChatEnabled`,
// il ne crée pas le groupe). Le backend éteint ou redémarré pendant les 15 min suivant une
// clôture suffisait donc à priver l'épreuve de son groupe, en silence — constaté le
// 2026-08-06 : 3 groupes seulement sur les 21 tournois de club-demo.
// La passe balaie donc toutes les clôtures des N derniers jours dont le groupe manque encore.
// Le filtre `groupChat: null` rend ce balayage auto-limitant (une épreuve traitée en sort),
// et la borne évite de rouvrir indéfiniment l'historique.
export const GROUP_CHAT_CATCHUP_DAYS = 30;

export async function runReminders(now: Date): Promise<void> {
  for (const w of REMINDER_WINDOWS) {
    const from = new Date(now.getTime() + (w.leadMin - REMINDER_PERIOD_MIN) * 60000);
    const to = new Date(now.getTime() + w.leadMin * 60000);
    const resas = await prisma.reservation.findMany({
      where: { status: 'CONFIRMED', startTime: { gt: from, lte: to } },
      select: { id: true },
    });
    for (const r of resas) {
      try {
        await notifyReservationReminder(r.id, w.key);
      } catch (e) {
        reportError(e, { source: 'reminders:reservation' });
      }
    }
  }

  // Rappel clôture d'inscription (tournoi/event) — fenêtre unique J-1.
  {
    const from = new Date(now.getTime() + (DEADLINE_REMINDER_LEAD_MIN - REMINDER_PERIOD_MIN) * 60000);
    const to = new Date(now.getTime() + DEADLINE_REMINDER_LEAD_MIN * 60000);
    const tournaments = await prisma.tournament.findMany({
      where: { status: 'PUBLISHED', registrationDeadline: { gt: from, lte: to } },
      select: { id: true },
    });
    for (const t of tournaments) {
      try {
        await notifyTournamentDeadlineReminder(t.id);
      } catch (e) {
        reportError(e, { source: 'reminders:tournament-deadline' });
      }
    }
    const deadlineEvents = await prisma.clubEvent.findMany({
      where: { status: 'PUBLISHED', registrationDeadline: { gt: from, lte: to } },
      select: { id: true },
    });
    for (const ev of deadlineEvents) {
      try {
        await notifyEventDeadlineReminder(ev.id);
      } catch (e) {
        reportError(e, { source: 'reminders:event-deadline' });
      }
    }
  }

  // Groupe de chat : déclenché à la clôture (lead 0), pas 24h avant comme les rappels — et
  // rattrapé tant que la clôture date de moins de GROUP_CHAT_CATCHUP_DAYS (cf. la constante).
  {
    const from = new Date(now.getTime() - GROUP_CHAT_CATCHUP_DAYS * 86_400_000);
    const to = now;
    const closedTournaments = await prisma.tournament.findMany({
      where: { status: 'PUBLISHED', groupChatEnabled: true, groupChat: null, registrationDeadline: { gt: from, lte: to } },
      select: { id: true },
    });
    for (const t of closedTournaments) {
      try { await groupChatService.createIfMissing('tournament', t.id); }
      catch (e) { reportError(e, { source: 'reminders:tournament-group-chat' }); }
    }
    const closedEvents = await prisma.clubEvent.findMany({
      where: { status: 'PUBLISHED', groupChatEnabled: true, groupChat: null, registrationDeadline: { gt: from, lte: to } },
      select: { id: true },
    });
    for (const ev of closedEvents) {
      try { await groupChatService.createIfMissing('event', ev.id); }
      catch (e) { reportError(e, { source: 'reminders:event-group-chat' }); }
    }
  }

  // Rappel jour J (tournoi/event) — mêmes fenêtres J-1/H-2 que les réservations.
  for (const w of REMINDER_WINDOWS) {
    const from = new Date(now.getTime() + (w.leadMin - REMINDER_PERIOD_MIN) * 60000);
    const to = new Date(now.getTime() + w.leadMin * 60000);
    const tournaments = await prisma.tournament.findMany({
      where: { status: 'PUBLISHED', startTime: { gt: from, lte: to } },
      select: { id: true },
    });
    for (const t of tournaments) {
      try {
        await notifyTournamentUpcomingReminder(t.id, w.key);
      } catch (e) {
        reportError(e, { source: 'reminders:tournament-upcoming' });
      }
    }
    const upcomingEvents = await prisma.clubEvent.findMany({
      where: { status: 'PUBLISHED', startTime: { gt: from, lte: to } },
      select: { id: true },
    });
    for (const ev of upcomingEvents) {
      try {
        await notifyEventUpcomingReminder(ev.id, w.key);
      } catch (e) {
        reportError(e, { source: 'reminders:event-upcoming' });
      }
    }
  }

  for (const w of PARTICIPATION_WINDOWS) {
    const from = new Date(now.getTime() + (w.leadMin - REMINDER_PERIOD_MIN) * 60000);
    const to = new Date(now.getTime() + w.leadMin * 60000);
    const tournaments = await prisma.tournament.findMany({
      where: { status: 'PUBLISHED', startTime: { gt: from, lte: to } },
      select: { id: true },
    });
    for (const t of tournaments) {
      try { await notifyParticipationRequest(t.id, w.key); }
      catch (e) { reportError(e, { source: 'reminders:tournament-participation' }); }
    }
  }

  // Passe post-match : réservations dont la fin tombe dans la tranche écoulée.
  const postFrom = new Date(now.getTime() - (RESULT_PROMPT_LEAD_MIN + REMINDER_PERIOD_MIN) * 60000);
  const postTo = new Date(now.getTime() - RESULT_PROMPT_LEAD_MIN * 60000);
  const played = await prisma.reservation.findMany({
    where: { status: 'CONFIRMED', type: 'COURT', endTime: { gt: postFrom, lte: postTo } },
    select: { id: true },
  });
  for (const r of played) {
    try {
      await notifyMatchResultPrompt(r.id);
    } catch (e) {
      reportError(e, { source: 'reminders:post-match' });
    }
  }

  // Avis de reconduction (loi Chatel, art. L215-1) — envoi à J-60, au milieu de la fenêtre
  // légale « au plus tôt trois mois, au plus tard un mois » avant l'échéance. La marge des
  // deux bords absorbe un job qui n'aurait pas tourné pendant quelques heures.
  //
  // Le filtre porte sur la colonne INDEXÉE renewal_deadline_at et reste une condition de
  // premier niveau ; la comparaison avec l'avis déjà envoyé se fait EN MÉMOIRE, sur les
  // quelques lignes de la tranche. Un OR Prisma ferait perdre l'index.
  {
    const leadMs = RENEWAL_NOTICE_LEAD_DAYS * 86_400_000;
    const from = new Date(now.getTime() + leadMs - REMINDER_PERIOD_MIN * 60000);
    const to = new Date(now.getTime() + leadMs);
    const due = await prisma.subscription.findMany({
      where: {
        status: { in: [...COVERING_STATUSES] },
        renewalDeadlineAt: { gt: from, lte: to },
      },
      select: { id: true, renewalDeadlineAt: true, renewalNoticeSentFor: true, cancelAt: true },
    });
    for (const s of due) {
      // Avis déjà envoyé POUR CETTE échéance : ne pas le répéter. La comparaison porte sur
      // l'échéance couverte, pas sur un drapeau : à la reconduction suivante l'échéance
      // change et un nouvel avis repart.
      if (s.renewalNoticeSentFor?.getTime() === s.renewalDeadlineAt?.getTime()) continue;
      // Arrêt déjà programmé avant l'échéance : il n'y a plus de reconduction à refuser,
      // donc rien à notifier.
      if (s.cancelAt && s.renewalDeadlineAt && s.cancelAt < s.renewalDeadlineAt) continue;
      try {
        await notifySubscriptionRenewalNotice(s.id);
      } catch (e) {
        reportError(e, { source: 'reminders:renewal-notice' });
      }
    }
  }

  // Sortie libre : une échéance franchie SANS avis rend la résiliation possible à tout
  // moment, engagement compris (art. L215-1). Sans cette passe, Palova opposerait un
  // engagement que la loi ne reconnaît plus — l'obligation ne serait qu'un email.
  {
    const passed = await prisma.subscription.findMany({
      where: {
        status: { in: [...COVERING_STATUSES] },
        freeExitSince: null,
        renewalDeadlineAt: { lte: now },
        // Un abonnement dont la couverture est déjà éteinte n'a plus rien à résilier :
        // le borner garde la tranche petite au lieu de rescanner tout le passé à chaque run.
        expiresAt: { gt: now },
      },
      select: { id: true, renewalDeadlineAt: true, renewalNoticeSentFor: true },
    });
    for (const s of passed) {
      if (s.renewalNoticeSentFor?.getTime() === s.renewalDeadlineAt?.getTime()) continue;
      try {
        await prisma.subscription.update({
          where: { id: s.id },
          data: { freeExitSince: s.renewalDeadlineAt! },
        });
      } catch (e) {
        reportError(e, { source: 'reminders:free-exit' });
      }
    }
  }
}

export function startReminderJob(): void {
  // TTL < période (15 min) : le verrou doit avoir expiré quand l'occurrence suivante arrive.
  cronOnce('reminders', REMINDER_PERIOD_MIN * 60 - 100, `*/${REMINDER_PERIOD_MIN} * * * *`, () => runReminders(new Date()));
  console.log('[reminders] Job de rappels démarré (toutes les 15 minutes)');
}
