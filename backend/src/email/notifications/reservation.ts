import { prisma } from '../../db/prisma';
import { dispatch } from '../../services/notification/dispatcher';
import { clubAppUrl, formatDateRangeFr } from '../links';
import { renderClubEmail, brandFromClub } from '../registry';
import { emailTemplates } from '../../services/club/emailTemplate.service';
import { euroLabel } from '../../utils/money';
import { accessControl } from '../../services/access/accessControl.service';
import { coachDisplay } from '../../services/lesson/coach.service';
import { EMAIL_CLUB_SELECT, MATCH_SPORT_SELECT, refActivite, reservationUrl, terrainLabel, typeActivite } from './shared';

/** Prévient un membre qu'un gestionnaire vient de le rattacher à une réservation. */
export async function notifyReservationMemberAssigned(reservationId: string, memberUserId: string): Promise<void> {
  const resa = await prisma.reservation.findUnique({
    where: { id: reservationId },
    include: { resource: { select: { name: true, ...MATCH_SPORT_SELECT, club: { select: EMAIL_CLUB_SELECT } } } },
  });
  if (!resa) return;
  const member = await prisma.user.findUnique({ where: { id: memberUserId }, select: { firstName: true, email: true } });
  if (!member?.email) return;

  const club = resa.resource.club;
  const dateLabel = formatDateRangeFr(resa.startTime, resa.endTime, club.timezone);
  const url = reservationUrl(club.slug, reservationId, {
    visibility: resa.visibility,
    sportKey: resa.resource.clubSport?.sport.key,
  });
  const override = await emailTemplates.getOverride(club.id, 'open_match.added');
  const mail = renderClubEmail('open_match.added', {
    prenom: member.firstName,
    phrase_par: 'Vous avez été ajouté·e à une réservation par le club.',
    terrain: resa.resource.name,
    terrain_label: terrainLabel(resa.resource),
    date: dateLabel,
    club: club.name,
    lien: url,
  }, brandFromClub(club), override);
  await dispatch({
    userId: memberUserId,
    clubId: club.id,
    category: 'MY_GAMES',
    type: 'reservation.member_assigned',
    title: "Ajout à une réservation",
    body: "Vous avez été ajouté à une réservation par le club.",
    url,
    email: { to: member.email, subject: mail.subject, html: mail.html, text: mail.text },
  });
}

/**
 * Prévient CHAQUE bénéficiaire réel d'un remboursement automatique à l'annulation — pas
 * systématiquement le titulaire de la réservation. La part d'un joueur qui avait rejoint et
 * payé au comptoir appartient à CE joueur (`recipientUserId`, résolu par l'appelant depuis le
 * participant du paiement) : sans distinction, le titulaire recevait « vous avez été
 * remboursé » pour de l'argent qui n'était pas le sien, et le joueur réellement remboursé
 * n'était prévenu de rien. `recipientUserId` absent/null ⇒ le titulaire (paiement de
 * l'organisateur, ou paiement anonyme au comptoir).
 */
export async function notifyReservationRefunded(
  reservationId: string,
  refunds: Array<{ amount: string; method: string; recipientUserId?: string | null }>,
): Promise<void> {
  if (refunds.length === 0) return;
  const resa = await prisma.reservation.findUnique({
    where: { id: reservationId },
    include: {
      user: { select: { id: true, firstName: true, email: true } },
      resource: { select: { name: true, ...MATCH_SPORT_SELECT, club: { select: EMAIL_CLUB_SELECT } } },
    },
  });
  if (!resa?.user) return;

  const groups = new Map<string, { amountCents: number; prepaid: boolean }>();
  for (const r of refunds) {
    const uid = r.recipientUserId ?? resa.user.id;
    const g = groups.get(uid) ?? { amountCents: 0, prepaid: false };
    g.amountCents += Math.round(Number(r.amount) * 100);
    if (r.method === 'PACK_CREDIT' || r.method === 'WALLET') g.prepaid = true;
    groups.set(uid, g);
  }

  const otherIds = [...groups.keys()].filter((id) => id !== resa.user!.id);
  const others = otherIds.length
    ? await prisma.user.findMany({ where: { id: { in: otherIds } }, select: { id: true, firstName: true, email: true } })
    : [];
  const usersById = new Map<string, { id: string; firstName: string; email: string | null }>(
    [resa.user, ...others].map((u) => [u.id, u]),
  );

  const club = resa.resource.club;
  const dateLabel = formatDateRangeFr(resa.startTime, resa.endTime, club.timezone);
  const url = clubAppUrl(club.slug, '/me/reservations');
  const override = await emailTemplates.getOverride(club.id, 'payment.refunded');

  for (const [uid, g] of groups) {
    const recipient = usersById.get(uid);
    if (!recipient?.email) continue;
    const amountLabel = (g.amountCents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2 }) + ' €';
    const mail = renderClubEmail('payment.refunded', {
      prenom: recipient.firstName,
      terrain: resa.resource.name,
      terrain_label: terrainLabel(resa.resource),
      date: dateLabel,
      club: club.name,
      montant: amountLabel,
      support_solde: g.prepaid ? ' recrédité sur votre solde (carnet / porte-monnaie)' : '',
      lien: url,
    }, brandFromClub(club), override);
    await dispatch({
      userId: recipient.id,
      clubId: club.id,
      category: 'PAYMENTS',
      type: 'payment.refunded',
      title: "Remboursement",
      body: `Vous avez été remboursé de ${amountLabel} pour votre réservation.`,
      url,
      email: { to: recipient.email, subject: mail.subject, html: mail.html, text: mail.text },
    });
  }
}

/** Prévient le joueur débité off-session d'un no-show (transparence — jamais de débit muet). */
export async function notifyNoShowCharged(reservationId: string, userId: string, amountCents: number): Promise<void> {
  const resa = await prisma.reservation.findUnique({
    where: { id: reservationId },
    include: { resource: { select: { name: true, ...MATCH_SPORT_SELECT, club: { select: EMAIL_CLUB_SELECT } } } },
  });
  if (!resa) return;
  const player = await prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, email: true } });
  if (!player?.email) return;

  const club = resa.resource.club;
  const dateLabel = formatDateRangeFr(resa.startTime, resa.endTime, club.timezone);
  const amountLabel = (amountCents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2 }) + ' €';
  const url = clubAppUrl(club.slug, '/me/reservations');
  const override = await emailTemplates.getOverride(club.id, 'payment.no_show_charged');
  const mail = renderClubEmail('payment.no_show_charged', {
    prenom: player.firstName,
    terrain: resa.resource.name,
    terrain_label: terrainLabel(resa.resource),
    date: dateLabel,
    club: club.name,
    montant: amountLabel,
    lien: url,
  }, brandFromClub(club), override);
  await dispatch({
    userId,
    clubId: club.id,
    category: 'PAYMENTS',
    type: 'payment.no_show_charged',
    title: 'Débit pour absence',
    body: `Vous avez été débité de ${amountLabel} pour une réservation non honorée du ${dateLabel}.`,
    url,
    email: { to: player.email, subject: mail.subject, html: mail.html, text: mail.text },
  });
}

/**
 * Réservation de terrain confirmée → un email à CHAQUE joueur de la partie.
 *
 * ⚠️ Ajouté le 2026-08-10 : réserver et payer un terrain n'envoyait rien du tout. C'est le
 * seul email que tout joueur attend d'un site de réservation, et la seule trace écrite qu'il
 * garde de son créneau — les partenaires sont donc servis comme l'organisateur : le créneau
 * les engage autant, et beaucoup ont réglé leur part.
 *
 * ⚠️ Best-effort, comme ses voisines : appelé via `safeNotify`, APRÈS le commit. Un email qui
 * ne part pas ne doit jamais défaire une réservation payée.
 */
export async function notifyReservationConfirmed(reservationId: string): Promise<void> {
  const resa = await prisma.reservation.findUnique({
    where: { id: reservationId },
    include: {
      resource: { select: { name: true, ...MATCH_SPORT_SELECT, club: { select: EMAIL_CLUB_SELECT } } },
      participants: { include: { user: { select: { id: true, firstName: true, email: true } } } },
    },
  });
  if (!resa) return;
  const club = resa.resource.club;
  const brand = brandFromClub(club);
  const emailType = 'reservation.confirmed';
  const override = await emailTemplates.getOverride(club.id, emailType);
  const dateLabel = formatDateRangeFr(resa.startTime, resa.endTime, club.timezone);
  const url = reservationUrl(club.slug, reservationId, {
    visibility: resa.visibility,
    sportKey: resa.resource.clubSport?.sport.key,
  });
  const prix = euroLabel(Math.round(Number(resa.totalPrice ?? 0) * 100));

  for (const p of resa.participants) {
    // Une place peut être tenue sans compte (le club l'a posée au comptoir) : personne à écrire.
    if (!p.userId || !p.user?.email) continue;
    const vars: Record<string, string> = {
      prenom: p.user.firstName ?? '',
      terrain: resa.resource.name,
      terrain_label: terrainLabel(resa.resource),
      date: dateLabel,
      prix,
      club: club.name,
      lien: url,
    };
    const mail = renderClubEmail(emailType, vars, brand, override);
    await dispatch({
      userId: p.userId,
      clubId: club.id,
      category: 'MY_GAMES',
      type: emailType,
      title: 'Réservation confirmée',
      body: `${resa.resource.name} — ${dateLabel}.`,
      url,
      email: { to: p.user.email, subject: mail.subject, html: mail.html, text: mail.text },
    });
  }
}

/**
 * Réservation annulée → cloche ET email à chaque joueur, sauf celui qui a lui-même annulé.
 *
 * ⚠️ L'email date de la recette du 2026-12-27 : le club annulait, le joueur n'avait qu'une alerte
 * dans l'appli et se déplaçait pour rien. `actorUserId` absent = c'est le club qui a agi.
 * ⚠️ Pas d'email sur un créneau déjà passé (le club range son planning), ni sur un cours : ses
 * élèves reçoivent déjà celui de `notifyActivityCancelledByClub('lesson')`.
 */
export async function notifyReservationCancelled(reservationId: string, actorUserId?: string): Promise<void> {
  const resa = await prisma.reservation.findUnique({
    where: { id: reservationId },
    include: {
      resource: {
        select: { name: true, ...MATCH_SPORT_SELECT, club: { select: EMAIL_CLUB_SELECT } },
      },
      lesson: { select: { id: true } },
      participants: { include: { user: { select: { id: true, firstName: true, email: true } } } },
    },
  });
  if (!resa) return;
  const club = resa.resource.club;
  const emailType = 'reservation.cancelled';
  const dateLabel = formatDateRangeFr(resa.startTime, resa.endTime, club.timezone);
  const url = clubAppUrl(club.slug, '/me/reservations');
  const withEmail = !resa.lesson && resa.endTime > new Date();
  const override = withEmail ? await emailTemplates.getOverride(club.id, emailType) : null;
  for (const p of resa.participants) {
    if (!p.userId || p.userId === actorUserId) continue;
    const mail = withEmail && p.user?.email ? renderClubEmail(emailType, {
      prenom: p.user.firstName ?? '',
      phrase_par: actorUserId ? 'L’organisateur a annulé votre partie.' : 'Votre club a annulé votre réservation.',
      terrain: resa.resource.name,
      terrain_label: terrainLabel(resa.resource),
      date: dateLabel,
      club: club.name,
      lien: url,
    }, brandFromClub(club), override) : null;
    await dispatch({
      userId: p.userId,
      clubId: club.id,
      category: 'MY_GAMES',
      type: emailType,
      title: "Réservation annulée",
      body: `Votre réservation du ${dateLabel} a été annulée.`,
      url,
      ...(mail ? { email: { to: p.user.email, subject: mail.subject, html: mail.html, text: mail.text } } : {}),
    });
  }
}

/**
 * Réservation déplacée par le club → cloche ET email (cf. `notifyReservationCancelled`).
 * `previous` = le créneau d'AVANT : la base ne le porte plus au moment de l'envoi, et c'est
 * l'information qui permet au joueur de reconnaître laquelle de ses réservations a bougé.
 */
export async function notifyReservationRescheduled(
  reservationId: string,
  previous?: { startTime: Date; endTime: Date },
  actorUserId?: string,
): Promise<void> {
  const resa = await prisma.reservation.findUnique({
    where: { id: reservationId },
    include: {
      resource: {
        select: { name: true, ...MATCH_SPORT_SELECT, club: { select: EMAIL_CLUB_SELECT } },
      },
      participants: { include: { user: { select: { id: true, firstName: true, email: true } } } },
    },
  });
  if (!resa) return;
  const club = resa.resource.club;
  const emailType = 'reservation.rescheduled';
  const newDateLabel = formatDateRangeFr(resa.startTime, resa.endTime, club.timezone);
  const oldDateLabel = previous ? formatDateRangeFr(previous.startTime, previous.endTime, club.timezone) : '';
  const url = reservationUrl(club.slug, reservationId, {
    visibility: resa.visibility,
    sportKey: resa.resource.clubSport?.sport.key,
  });
  const withEmail = resa.endTime > new Date();
  const override = withEmail ? await emailTemplates.getOverride(club.id, emailType) : null;
  for (const p of resa.participants) {
    if (!p.userId || p.userId === actorUserId) continue;
    const mail = withEmail && p.user?.email ? renderClubEmail(emailType, {
      prenom: p.user.firstName ?? '',
      terrain: resa.resource.name,
      terrain_label: terrainLabel(resa.resource),
      date: newDateLabel,
      ancienne_date: oldDateLabel,
      club: club.name,
      lien: url,
    }, brandFromClub(club), override) : null;
    await dispatch({
      userId: p.userId,
      clubId: club.id,
      category: 'MY_GAMES',
      type: emailType,
      title: "Réservation déplacée",
      body: `Votre réservation a été déplacée au ${newDateLabel}.`,
      url,
      ...(mail ? { email: { to: p.user.email, subject: mail.subject, html: mail.html, text: mail.text } } : {}),
    });
  }
}

export async function notifyActivityCancelledByClub(
  kind: 'tournament' | 'event' | 'lesson',
  activityId: string,
): Promise<void> {
  if (kind === 'tournament') {
    const tournament = await prisma.tournament.findUnique({
      where: { id: activityId },
      include: {
        club: { select: EMAIL_CLUB_SELECT },
        registrations: {
          where: { status: { in: ['CONFIRMED', 'WAITLISTED'] } },
          include: {
            captain: { select: { id: true, email: true, firstName: true } },
            partner: { select: { id: true, email: true, firstName: true } },
          },
        },
      },
    });
    if (!tournament) return;
    const club = tournament.club;
    const brand = brandFromClub(club);
    const dateLabel = tournament.startTime ? formatDateRangeFr(tournament.startTime, tournament.endTime, club.timezone) : '';
    const url = clubAppUrl(club.slug, `/tournois/${tournament.id}`);
    const override = await emailTemplates.getOverride(club.id, 'activity.cancelled_by_club');
    const seen = new Set<string>();
    for (const reg of tournament.registrations) {
      for (const user of [reg.captain, reg.partner]) {
        if (!user || seen.has(user.id)) continue;
        seen.add(user.id);
        const mail = renderClubEmail('activity.cancelled_by_club', {
          prenom: user.firstName,
          activite: tournament.name,
          ref_activite: refActivite('tournament'),
          type_activite: typeActivite('tournament'),
          club: club.name,
          date: dateLabel,
          lien: url,
        }, brand, override);
        await dispatch({
          userId: user.id,
          clubId: club.id,
          category: 'MY_REGISTRATIONS',
          type: 'activity.cancelled_by_club',
          title: "Annulé par le club",
          body: `« ${tournament.name} » a été annulé par le club.`,
          url,
          email: user.email ? { to: user.email, subject: mail.subject, html: mail.html, text: mail.text } : undefined,
        });
      }
    }
  } else if (kind === 'event') {
    const event = await prisma.clubEvent.findUnique({
      where: { id: activityId },
      include: {
        club: { select: EMAIL_CLUB_SELECT },
        registrations: {
          where: { status: { in: ['CONFIRMED', 'WAITLISTED'] } },
          include: { user: { select: { id: true, email: true, firstName: true } } },
        },
      },
    });
    if (!event) return;
    const club = event.club;
    const brand = brandFromClub(club);
    const dateLabel = formatDateRangeFr(event.startTime, event.endTime ?? event.startTime, club.timezone);
    const url = clubAppUrl(club.slug, `/events/${event.id}`);
    const override = await emailTemplates.getOverride(club.id, 'activity.cancelled_by_club');
    for (const reg of event.registrations) {
      const user = reg.user;
      const mail = renderClubEmail('activity.cancelled_by_club', {
        prenom: user.firstName,
        activite: event.name,
        ref_activite: refActivite('event'),
        type_activite: typeActivite('event'),
        club: club.name,
        date: dateLabel,
        lien: url,
      }, brand, override);
      await dispatch({
        userId: user.id,
        clubId: club.id,
        category: 'MY_REGISTRATIONS',
        type: 'activity.cancelled_by_club',
        title: "Annulé par le club",
        body: `« ${event.name} » a été annulé par le club.`,
        url,
        email: user.email ? { to: user.email, subject: mail.subject, html: mail.html, text: mail.text } : undefined,
      });
    }
  } else {
    // kind === 'lesson'
    const lesson = await prisma.lesson.findUnique({
      where: { id: activityId },
      include: {
        club: { select: EMAIL_CLUB_SELECT },
        coach: { select: { name: true, user: { select: { firstName: true, lastName: true } } } },
        reservation: { select: { startTime: true, endTime: true } },
        enrollments: {
          where: { status: { in: ['CONFIRMED', 'WAITLISTED'] } },
          include: { user: { select: { id: true, email: true, firstName: true } } },
        },
      },
    });
    if (!lesson) return;
    const club = lesson.club;
    const brand = brandFromClub(club);
    const coachName = lesson.coach ? coachDisplay(lesson.coach).name : null;
    const activityName = coachName ? `Cours — ${coachName}` : 'Cours';
    const dateLabel = formatDateRangeFr(lesson.reservation.startTime, lesson.reservation.endTime, club.timezone);
    const url = clubAppUrl(club.slug, `/cours/${lesson.id}`);
    const override = await emailTemplates.getOverride(club.id, 'activity.cancelled_by_club');
    for (const enr of lesson.enrollments) {
      const user = enr.user;
      const mail = renderClubEmail('activity.cancelled_by_club', {
        prenom: user.firstName,
        activite: activityName,
        ref_activite: refActivite('lesson'),
        type_activite: typeActivite('lesson'),
        club: club.name,
        date: dateLabel,
        lien: url,
      }, brand, override);
      await dispatch({
        userId: user.id,
        clubId: club.id,
        category: 'MY_REGISTRATIONS',
        type: 'activity.cancelled_by_club',
        title: "Annulé par le club",
        body: `« ${activityName} » a été annulé par le club.`,
        url,
        email: user.email ? { to: user.email, subject: mail.subject, html: mail.html, text: mail.text } : undefined,
      });
    }
  }
}

export async function notifyReservationReminder(reservationId: string, window: 'J-1' | 'H-2'): Promise<void> {
  const resa = await prisma.reservation.findUnique({
    where: { id: reservationId },
    include: {
      resource: {
        select: { name: true, ...MATCH_SPORT_SELECT, club: { select: { id: true, name: true, slug: true, timezone: true } } },
      },
      participants: { select: { userId: true } },
    },
  });
  if (!resa) return;
  if (resa.status !== 'CONFIRMED') return;
  const club = resa.resource.club;
  const dateLabel = formatDateRangeFr(resa.startTime, resa.endTime, club.timezone);
  const url = reservationUrl(club.slug, reservationId, {
    visibility: resa.visibility,
    sportKey: resa.resource.clubSport?.sport.key,
  });
  for (const p of resa.participants) {
    const code = await accessControl.codeForReminder(reservationId, p.userId);
    await dispatch({
      userId: p.userId,
      clubId: club.id,
      category: 'REMINDERS',
      type: 'reminder.upcoming_game',
      title: window === 'H-2' ? "Votre partie est dans 2 h" : "Rappel : partie demain",
      body: `Votre réservation ${resa.resource.name} — ${dateLabel}.${code ? ` Code de la porte : ${code}.` : ''}`,
      url,
      data: { reservationId, window },
    });
  }
}
