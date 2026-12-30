import { DateTime } from 'luxon';
import { prisma } from '../../db/prisma';
import { dispatch } from '../../services/notification/dispatcher';
import { clubAppUrl, formatDateFr, formatDateRangeFr } from '../links';
import { renderClubEmail, brandFromClub } from '../registry';
import { emailTemplates } from '../../services/club/emailTemplate.service';
import { isUndeliverable } from '../mailer';
import { HOST_CONTACT_SELECT, hostChannels, hostContactable } from '../../services/tournament/hostContact';
import { agendaVars, clubPlace } from '../agendaLinks';
import { ARRIVAL_MARGIN_MIN } from '../../services/tournamentDraw/convocations';
import { EMAIL_CLUB_SELECT, PlayerAction, fullName, notifyOrganizers, organizers, playerNotifContent, refActivite, typeActivite } from './shared';

// ----------------------------------------------------------------- Tournois

export const tournamentInclude = {
  tournament: {
    include: { club: { select: EMAIL_CLUB_SELECT } },
  },
  captain: { select: { id: true, email: true, firstName: true, lastName: true } },
  partner: { select: { id: true, email: true, firstName: true, lastName: true } },
} as const;

export async function loadTournamentRegistration(registrationId: string) {
  return prisma.tournamentRegistration.findUnique({ where: { id: registrationId }, include: tournamentInclude });
}

export async function sendTournamentPlayerEmails(
  reg: NonNullable<Awaited<ReturnType<typeof loadTournamentRegistration>>>,
  action: PlayerAction,
  /** Limite l'envoi à un seul des deux joueurs. */
  onlyUserId?: string,
): Promise<void> {
  const t = reg.tournament;
  const brand = brandFromClub(t.club);
  const dateLabel = formatDateRangeFr(t.startTime, t.endTime, t.club.timezone);
  const url = clubAppUrl(t.club.slug, `/tournois/${t.id}`);
  const emailType = `registration.${action}`;
  const override = await emailTemplates.getOverride(t.club.id, emailType);
  const recipients = [
    { user: reg.captain, partner: reg.partner },
    { user: reg.partner, partner: reg.captain },
  ].filter(({ user }) => !onlyUserId || user.id === onlyUserId);
  // Pas d'agenda en liste d'attente ni après une annulation : rien n'est encore (ou plus) prévu.
  const agenda = action === 'confirmed' || action === 'promoted' ? agendaFor(t, reg.convocationSentFor) : {};
  for (const { user, partner } of recipients) {
    if (!user.email) continue;
    const coequipier = fullName(partner);
    const vars: Record<string, string> = {
      prenom: user.firstName,
      activite: t.name,
      ref_activite: refActivite('tournament'),
      type_activite: typeActivite('tournament'),
      club: t.club.name,
      date: dateLabel,
      lien: url,
      coequipier,
      phrase_coequipier: coequipier ? ` Vous êtes inscrit·e en binôme avec ${coequipier}.` : '',
      date_limite_annulation: formatDateFr(t.registrationDeadline, t.club.timezone),
      ...agenda,
    };
    const mail = renderClubEmail(emailType, vars, brand, override);
    const notifType =
      action === 'confirmed'
        ? 'registration.confirmed'
        : action === 'waitlisted'
          ? 'registration.waitlisted'
          : action === 'promoted'
            ? 'registration.promoted'
            : 'registration.cancelled';
    const { title, body } = playerNotifContent(action, t.name);
    await dispatch({
      userId: user.id,
      clubId: t.club.id,
      category: 'MY_REGISTRATIONS',
      type: notifType,
      title,
      body,
      url,
      email: { to: user.email, subject: mail.subject, html: mail.html, text: mail.text },
    });
  }
}

/**
 * Nouvelle inscription — ou, avec `swap`, un joueur qui en remplace un autre dans la même : lui
 * reçoit l'inscription, son coéquipier « votre coéquipier change » (sauf s'il a fait le geste).
 */
export async function notifyTournamentRegistration(
  registrationId: string,
  swap?: { newUserId: string; removedName: string; byCaptain?: boolean },
): Promise<void> {
  const reg = await loadTournamentRegistration(registrationId);
  if (!reg) return;
  const action: PlayerAction = reg.status === 'WAITLISTED' ? 'waitlisted' : 'confirmed';
  await sendTournamentPlayerEmails(reg, action, swap?.newUserId);
  if (swap?.byCaptain) return;
  if (swap) await sendPartnerChanged(reg, swap);
  const confirmedCount = await prisma.tournamentRegistration.count({
    where: { tournamentId: reg.tournamentId, status: 'CONFIRMED' },
  });
  await notifyOrganizers({
    clubId: reg.tournament.clubId,
    brand: brandFromClub(reg.tournament.club),
    slug: reg.tournament.club.slug,
    activityType: 'tournament',
    activityName: reg.tournament.name,
    kind: 'registration',
    playerNames: `${fullName(reg.captain)} & ${fullName(reg.partner)}`,
    statusLabel: action === 'waitlisted' ? "en liste d'attente" : 'confirmée',
    confirmedCount,
  });
}

export async function notifyTournamentCancellation(registrationId: string): Promise<void> {
  const reg = await loadTournamentRegistration(registrationId);
  if (!reg) return;
  await sendTournamentPlayerEmails(reg, 'cancelled');
  await notifyOrganizers({
    clubId: reg.tournament.clubId,
    brand: brandFromClub(reg.tournament.club),
    slug: reg.tournament.club.slug,
    activityType: 'tournament',
    activityName: reg.tournament.name,
    kind: 'cancellation',
    playerNames: `${fullName(reg.captain)} & ${fullName(reg.partner)}`,
    statusLabel: '',
    confirmedCount: null,
  });
}

export async function notifyTournamentPromotion(registrationId: string): Promise<void> {
  const reg = await loadTournamentRegistration(registrationId);
  if (!reg) return;
  await sendTournamentPlayerEmails(reg, 'promoted');
}

/**
 * Un joueur est remplacé à la table de marque (J/A) : la même inscription (même id)
 * accueille un nouveau captain/partnerUserId, donc `notifyTournamentCancellation(regId)`
 * ne peut plus atteindre l'ancien joueur une fois le swap fait (le champ a déjà changé).
 * On lui envoie ici, ciblé, `registration.replaced` — il n'a rien demandé, « désinscription
 * confirmée » serait faux — avec les infos de l'ancien joueur capturées AVANT le swap par
 * l'appelant. `byCaptain` : c'est son coéquipier qui a changé de partenaire, pas le club. Le remplaçant (et le coéquipier restant) sont notifiés
 * séparément via `notifyTournamentRegistration(regId)`, appelé APRÈS le swap.
 */
export async function notifyTournamentReplacement(opts: {
  tournamentId: string;
  removedPlayer: { id: string; email: string | null; firstName: string; lastName: string };
  remainingPlayerName: string;
  byCaptain?: boolean;
}): Promise<void> {
  if (!opts.removedPlayer.email) return;
  const t = await prisma.tournament.findUnique({
    where: { id: opts.tournamentId },
    select: {
      id: true, name: true, startTime: true, endTime: true, registrationDeadline: true,
      club: { select: EMAIL_CLUB_SELECT },
    },
  });
  if (!t) return;

  const brand = brandFromClub(t.club);
  const dateLabel = formatDateRangeFr(t.startTime, t.endTime, t.club.timezone);
  const url = clubAppUrl(t.club.slug, `/tournois/${t.id}`);
  const emailType = 'registration.replaced';
  const override = await emailTemplates.getOverride(t.club.id, emailType);
  const vars: Record<string, string> = {
    prenom: opts.removedPlayer.firstName,
    activite: t.name,
    club: t.club.name,
    date: dateLabel,
    lien: url,
    coequipier: opts.remainingPlayerName,
    raison: opts.byCaptain
      ? `${opts.remainingPlayerName} a choisi un autre coéquipier`
      : `Le club ou le juge-arbitre a inscrit un autre joueur à votre place, avec ${opts.remainingPlayerName}`,
  };
  const mail = renderClubEmail(emailType, vars, brand, override);
  await dispatch({
    userId: opts.removedPlayer.id,
    clubId: t.club.id,
    category: 'MY_REGISTRATIONS',
    type: emailType,
    title: 'Vous avez été remplacé·e',
    body: `« ${t.name} » : ${vars.raison}.`,
    url,
    email: { to: opts.removedPlayer.email, subject: mail.subject, html: mail.html, text: mail.text },
  });
}

type MailTournament = NonNullable<Awaited<ReturnType<typeof loadTournamentRegistration>>>['tournament'];

/** « Prénom Nom · téléphone · mail » du J/A. ⚠️ Suit SON réglage de contact, comme la fiche. */
async function refereeContactLine(t: MailTournament): Promise<string> {
  const referee = t.refereeUserId ? await prisma.clubMembership.findUnique({
    where: { userId_clubId: { userId: t.refereeUserId, clubId: t.club.id } },
    select: { status: true, isReferee: true, ...HOST_CONTACT_SELECT, user: { select: { firstName: true, lastName: true } } },
  }) : null;
  const open = referee && hostContactable(
    { status: referee.status, facet: referee.isReferee, policy: referee.refereeContactPolicy }, t.registrationDeadline, new Date(),
  );
  const channels = open ? hostChannels(referee) : null;
  return channels && (channels.phone || channels.email)
    ? [fullName(referee!.user), channels.phone, channels.email].filter(Boolean).join(' · ')
    : t.contactInfo ?? '';
}

const placeOf = (t: MailTournament) => clubPlace(t.club);

/** Liens d'agenda, à l'heure de la paire si elle est convoquée. */
function agendaFor(t: MailTournament, own: Date | null) {
  return agendaVars(t.club.slug, {
    id: t.id, name: t.name, startTime: own ?? t.startTime, endTime: t.endTime,
    clubName: t.club.name, place: placeOf(t), pageUrl: clubAppUrl(t.club.slug, `/tournois/${t.id}`),
  });
}

const PAIR = (reg: { captain: PairUser; partner: PairUser }) => [
  { user: reg.captain, partner: reg.partner },
  { user: reg.partner, partner: reg.captain },
];
type PairUser = { id: string; email: string; firstName: string; lastName: string };

async function sendPartnerChanged(
  reg: NonNullable<Awaited<ReturnType<typeof loadTournamentRegistration>>>,
  swap: { newUserId: string; removedName: string },
): Promise<void> {
  const t = reg.tournament;
  const type = 'registration.partner_changed';
  const [override, contact] = await Promise.all([emailTemplates.getOverride(t.club.id, type), refereeContactLine(t)]);
  const url = clubAppUrl(t.club.slug, `/tournois/${t.id}`);
  for (const { user, partner } of PAIR(reg)) {
    if (user.id === swap.newUserId) continue;
    const coequipier = fullName(partner);
    const mail = renderClubEmail(type, {
      prenom: user.firstName, activite: t.name, club: t.club.name, ancien: swap.removedName,
      date: formatDateRangeFr(t.startTime, t.endTime, t.club.timezone), adresse: placeOf(t),
      coequipier, contact, lien: url, ...agendaFor(t, reg.convocationSentFor),
    }, brandFromClub(t.club), override);
    await dispatch({
      userId: user.id, clubId: t.club.id, category: 'MY_REGISTRATIONS', type,
      title: 'Nouveau coéquipier',
      body: `« ${t.name} » : ${swap.removedName} ne joue pas, vous faites équipe avec ${coequipier}.`,
      url,
      email: user.email ? { to: user.email, subject: mail.subject, html: mail.html, text: mail.text } : null,
    });
  }
}

/**
 * Le club a changé la date ou l'heure du tournoi : à tous les inscrits, liste d'attente comprise.
 * ⚠️ Les convocations viennent d'être effacées : sans ce mail, le joueur garde l'ancienne heure.
 */
export async function notifyTournamentMoved(tournamentId: string, previousStart: Date): Promise<void> {
  const regs = await prisma.tournamentRegistration.findMany({
    where: { tournamentId, status: { in: ['CONFIRMED', 'WAITLISTED'] } },
    include: tournamentInclude,
  });
  if (regs.length === 0) return;
  const t = regs[0].tournament;
  const type = 'registration.tournament_moved';
  const [override, contact] = await Promise.all([emailTemplates.getOverride(t.club.id, type), refereeContactLine(t)]);
  const url = clubAppUrl(t.club.slug, `/tournois/${t.id}`);
  const date = formatDateRangeFr(t.startTime, t.endTime, t.club.timezone);
  for (const reg of regs) {
    const confirmed = reg.status === 'CONFIRMED';
    for (const { user, partner } of PAIR(reg)) {
      const mail = renderClubEmail(type, {
        prenom: user.firstName, activite: t.name, club: t.club.name, date,
        ancienne_date: formatDateFr(previousStart, t.club.timezone), adresse: placeOf(t),
        coequipier: fullName(partner), contact, lien: url,
        phrase_convocation: confirmed
          ? "Si vous aviez déjà reçu une heure de convocation, elle n'est plus valable : attendez la nouvelle."
          : "Vous êtes toujours en liste d'attente.",
        ...(confirmed ? agendaFor(t, null) : {}),
      }, brandFromClub(t.club), override);
      await dispatch({
        userId: user.id, clubId: t.club.id, category: 'MY_REGISTRATIONS', type,
        title: "Le tournoi change d'horaire", body: `« ${t.name} » : nouvelle date, ${date}.`, url,
        email: user.email ? { to: user.email, subject: mail.subject, html: mail.html, text: mail.text } : null,
      });
    }
  }
}

/** Jours avant le tournoi où l'on demande aux paires si elles viennent. */
export type ParticipationWindow = 'J-6' | 'J-3';

/**
 * « Vous venez toujours ? » — aux paires confirmées qui n'ont pas répondu.
 * ⚠️ Une paire inscrite après J-6 reçoit à J-3 sa PREMIÈRE question, pas une « relance ».
 */
export async function notifyParticipationRequest(tournamentId: string, window: ParticipationWindow): Promise<void> {
  const regs = await prisma.tournamentRegistration.findMany({
    where: {
      tournamentId, status: 'CONFIRMED', participationAnswer: null,
      tournament: { status: 'PUBLISHED', drawStatus: { notIn: ['RUNNING', 'COMPLETED'] }, OR: [{ askParticipation: null }, { askParticipation: true }] },
    },
    include: tournamentInclude,
  });
  if (regs.length === 0) return;
  const t = regs[0].tournament;
  const type = 'registration.participation_request';
  const [override, contact] = await Promise.all([emailTemplates.getOverride(t.club.id, type), refereeContactLine(t)]);
  const url = clubAppUrl(t.club.slug, `/tournois/${t.id}`);
  const date = formatDateRangeFr(t.startTime, t.endTime, t.club.timezone);
  const firstAsk = t.startTime.getTime() - 6 * 86_400_000;
  const phrase_empechement = t.registrationDeadline > new Date()
    ? `Un empêchement ? Dites-le au même endroit. L'inscription peut aussi être modifiée jusqu'au ${formatDateFr(t.registrationDeadline, t.club.timezone)}.`
    : 'Un empêchement ? Dites-le au même endroit, le juge-arbitre sera prévenu.';
  for (const reg of regs) {
    const again = window === 'J-3' && reg.createdAt.getTime() < firstAsk;
    const question = again ? 'il nous manque votre réponse' : 'vous venez toujours ?';
    for (const { user, partner } of PAIR(reg)) {
      const mail = renderClubEmail(type, {
        prenom: user.firstName, activite: t.name, club: t.club.name, question, date, adresse: placeOf(t),
        coequipier: fullName(partner), phrase_empechement, contact, lien: url,
      }, brandFromClub(t.club), override);
      await dispatch({
        userId: user.id, clubId: t.club.id, category: 'MY_REGISTRATIONS', type,
        title: again ? 'Il nous manque votre réponse' : 'Vous venez toujours ?',
        body: `« ${t.name} », ${date}. Répondez pour vous et ${partner.firstName}.`,
        url,
        email: user.email ? { to: user.email, subject: mail.subject, html: mail.html, text: mail.text } : null,
      });
    }
  }
}

/** Une paire annonce son absence : au J/A du tournoi, à défaut à l'équipe du club. */
export async function notifyParticipationDeclined(registrationId: string): Promise<void> {
  const reg = await loadTournamentRegistration(registrationId);
  if (!reg) return;
  const t = reg.tournament;
  const referee = t.refereeUserId ? await prisma.user.findUnique({
    where: { id: t.refereeUserId }, select: { id: true, email: true, firstName: true },
  }) : null;
  const to = referee ? [referee] : await organizers(t.club.id);
  const type = 'organizer.participation_declined';
  const override = await emailTemplates.getOverride(t.club.id, type);
  const joueurs = `${fullName(reg.captain)} & ${fullName(reg.partner)}`;
  const lien = clubAppUrl(t.club.slug, referee ? `/me/refereeing/${t.id}` : `/admin/tournaments/${t.id}/table`);
  for (const u of to) {
    const mail = renderClubEmail(type, {
      prenom: u.firstName, joueurs, activite: t.name, date: formatDateRangeFr(t.startTime, t.endTime, t.club.timezone), lien,
    }, brandFromClub(t.club), override);
    await dispatch({
      userId: u.id, clubId: t.club.id, category: 'ORGANIZER', type,
      // Il doit agir vite, et un J/A hors équipe ne voit même pas la ligne de réglage.
      forceEmail: true,
      title: 'Une paire ne vient pas', body: `${joueurs} ne viendront pas à « ${t.name} ».`, url: lien,
      email: u.email ? { to: u.email, subject: mail.subject, html: mail.html, text: mail.text } : null,
    });
  }
}

/** Jour et heure d'une convocation, à l'heure du club. */
function convocationLabels(at: Date, timezone: string | null) {
  const d = DateTime.fromJSDate(at, { zone: timezone || 'Europe/Paris' }).setLocale('fr');
  return { date: d.toFormat('cccc d LLLL yyyy'), heure: d.toFormat("HH'h'mm") };
}

/**
 * Convocations : l'heure du premier match, à chaque joueur des paires passées.
 *
 * ⚠️ L'heure lue est `convocationSentFor` (ce qu'on s'est engagé à annoncer), jamais le brouillon.
 * ⚠️ Pas de `preferPush` : une convocation se retrouve dans sa boîte mail, le push ne la double pas.
 */
export async function notifyTournamentConvocations(items: { id: string; changed: boolean }[]): Promise<void> {
  const changedById = new Map(items.map((i) => [i.id, i.changed]));
  const regs = await prisma.tournamentRegistration.findMany({
    where: { id: { in: items.map((i) => i.id) }, status: 'CONFIRMED' },
    include: tournamentInclude,
  });
  if (regs.length === 0) return;
  const t = regs[0].tournament;
  const type = 'registration.convocation';
  const [override, contact] = await Promise.all([emailTemplates.getOverride(t.club.id, type), refereeContactLine(t)]);
  const brand = brandFromClub(t.club);
  const url = clubAppUrl(t.club.slug, `/tournois/${t.id}`);
  const adresse = placeOf(t);

  for (const reg of regs) {
    if (!reg.convocationSentFor) continue;
    const { date, heure } = convocationLabels(reg.convocationSentFor, t.club.timezone);
    const objet = changedById.get(reg.id) ? 'Nouvel horaire' : 'Convocation';
    for (const { user, partner } of [
      { user: reg.captain, partner: reg.partner },
      { user: reg.partner, partner: reg.captain },
    ]) {
      const coequipier = fullName(partner);
      const partnerHasMail = !!partner.email && !isUndeliverable(partner.email);
      const vars: Record<string, string> = {
        prenom: user.firstName, activite: t.name, club: t.club.name, objet, date, heure,
        avance: String(ARRIVAL_MARGIN_MIN), adresse, coequipier, contact, lien: url,
        ...agendaFor(t, reg.convocationSentFor),
        phrase_transmettre: partnerHasMail ? ''
          : ` ${coequipier} n'a pas d'adresse mail enregistrée : pensez à lui transmettre cet horaire.`,
      };
      const mail = renderClubEmail(type, vars, brand, override);
      await dispatch({
        userId: user.id, clubId: t.club.id, category: 'MY_REGISTRATIONS', type,
        title: `${objet} : ${heure}`,
        body: `« ${t.name} » : premier match le ${date} à ${heure}. Arrivez ${ARRIVAL_MARGIN_MIN} minutes en avance.`,
        url,
        email: user.email ? { to: user.email, subject: mail.subject, html: mail.html, text: mail.text } : null,
      });
    }
  }
}

// ------------------------------------------------------------------ Events

export const eventInclude = {
  event: {
    include: { club: { select: EMAIL_CLUB_SELECT } },
  },
  user: { select: { id: true, email: true, firstName: true, lastName: true } },
} as const;

export async function loadEventRegistration(registrationId: string) {
  return prisma.eventRegistration.findUnique({ where: { id: registrationId }, include: eventInclude });
}

export async function sendEventPlayerEmail(
  reg: NonNullable<Awaited<ReturnType<typeof loadEventRegistration>>>,
  action: PlayerAction,
): Promise<void> {
  const e = reg.event;
  if (!reg.user.email) return;
  const brand = brandFromClub(e.club);
  const dateLabel = formatDateRangeFr(e.startTime, e.endTime, e.club.timezone);
  const url = clubAppUrl(e.club.slug, `/events/${e.id}`);
  const emailType = `registration.${action}`;
  const override = await emailTemplates.getOverride(e.club.id, emailType);
  const vars: Record<string, string> = {
    prenom: reg.user.firstName,
    activite: e.name,
    ref_activite: refActivite('event'),
    type_activite: typeActivite('event'),
    club: e.club.name,
    date: dateLabel,
    lien: url,
    coequipier: '',
    phrase_coequipier: '',
    date_limite_annulation: formatDateFr(e.registrationDeadline, e.club.timezone),
  };
  const mail = renderClubEmail(emailType, vars, brand, override);
  const notifType =
    action === 'confirmed'
      ? 'registration.confirmed'
      : action === 'waitlisted'
        ? 'registration.waitlisted'
        : action === 'promoted'
          ? 'registration.promoted'
          : 'registration.cancelled';
  const { title, body } = playerNotifContent(action, e.name);
  await dispatch({
    userId: reg.user.id,
    clubId: e.club.id,
    category: 'MY_REGISTRATIONS',
    type: notifType,
    title,
    body,
    url,
    email: { to: reg.user.email, subject: mail.subject, html: mail.html, text: mail.text },
  });
}

export async function notifyEventRegistration(registrationId: string): Promise<void> {
  const reg = await loadEventRegistration(registrationId);
  if (!reg) return;
  const action: PlayerAction = reg.status === 'WAITLISTED' ? 'waitlisted' : 'confirmed';
  await sendEventPlayerEmail(reg, action);
  const confirmedCount = await prisma.eventRegistration.count({
    where: { eventId: reg.eventId, status: 'CONFIRMED' },
  });
  await notifyOrganizers({
    clubId: reg.event.clubId,
    brand: brandFromClub(reg.event.club),
    slug: reg.event.club.slug,
    activityType: 'event',
    activityName: reg.event.name,
    kind: 'registration',
    playerNames: fullName(reg.user),
    statusLabel: action === 'waitlisted' ? "en liste d'attente" : 'confirmée',
    confirmedCount,
  });
}

export async function notifyEventCancellation(registrationId: string): Promise<void> {
  const reg = await loadEventRegistration(registrationId);
  if (!reg) return;
  await sendEventPlayerEmail(reg, 'cancelled');
  await notifyOrganizers({
    clubId: reg.event.clubId,
    brand: brandFromClub(reg.event.club),
    slug: reg.event.club.slug,
    activityType: 'event',
    activityName: reg.event.name,
    kind: 'cancellation',
    playerNames: fullName(reg.user),
    statusLabel: '',
    confirmedCount: null,
  });
}

export async function notifyEventPromotion(registrationId: string): Promise<void> {
  const reg = await loadEventRegistration(registrationId);
  if (!reg) return;
  await sendEventPlayerEmail(reg, 'promoted');
}

// ------------------------------------- Rappels tournoi/event (clôture, jour J)

/** Vrai si `t`/`e` est une épreuve publiée (les rappels ne concernent jamais DRAFT/CANCELLED). */
export function isPublished(status: string): boolean {
  return status === 'PUBLISHED';
}

export async function notifyTournamentDeadlineReminder(tournamentId: string): Promise<void> {
  const t = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    include: {
      club: { select: EMAIL_CLUB_SELECT },
      registrations: {
        where: { status: 'CONFIRMED' },
        include: {
          captain: { select: { id: true, email: true, firstName: true, lastName: true } },
          partner: { select: { id: true, email: true, firstName: true, lastName: true } },
        },
      },
    },
  });
  if (!t || !isPublished(t.status) || t.registrations.length === 0) return;
  const brand = brandFromClub(t.club);
  const url = clubAppUrl(t.club.slug, `/tournois/${t.id}`);
  const dateLimite = formatDateFr(t.registrationDeadline, t.club.timezone);
  const override = await emailTemplates.getOverride(t.club.id, 'registration.deadline_reminder');
  for (const reg of t.registrations) {
    const recipients = [
      { user: reg.captain, partner: reg.partner },
      { user: reg.partner, partner: reg.captain },
    ];
    for (const { user, partner } of recipients) {
      if (!user.email) continue;
      const coequipier = fullName(partner);
      const vars: Record<string, string> = {
        prenom: user.firstName,
        activite: t.name,
        ref_activite: refActivite('tournament'),
        club: t.club.name,
        date_limite: dateLimite,
        lien: url,
        coequipier,
        phrase_coequipier: coequipier ? ` Vous êtes inscrit·e en binôme avec ${coequipier}.` : '',
      };
      const mail = renderClubEmail('registration.deadline_reminder', vars, brand, override);
      await dispatch({
        userId: user.id,
        clubId: t.club.id,
        category: 'MY_REGISTRATIONS',
        type: 'registration.deadline_reminder',
        title: 'La clôture des inscriptions approche',
        body: `Dernier délai pour modifier ton inscription à « ${t.name} » : ${dateLimite}.`,
        url,
        email: { to: user.email, subject: mail.subject, html: mail.html, text: mail.text },
        preferPush: true,
        // Mis de côté (2026-07-29, demande Emil) : ce mail créait de la confusion sur des
        // events sans enjeu (ex. portes ouvertes gratuites). Cloche/push restent actifs ;
        // réactivation = retirer allowChannels ci-dessous.
        allowChannels: { email: false },
      });
    }
  }
}

export async function notifyEventDeadlineReminder(eventId: string): Promise<void> {
  const e = await prisma.clubEvent.findUnique({
    where: { id: eventId },
    include: {
      club: { select: EMAIL_CLUB_SELECT },
      registrations: {
        where: { status: 'CONFIRMED' },
        include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
      },
    },
  });
  if (!e || !isPublished(e.status) || e.registrations.length === 0) return;
  const brand = brandFromClub(e.club);
  const url = clubAppUrl(e.club.slug, `/events/${e.id}`);
  const dateLimite = formatDateFr(e.registrationDeadline, e.club.timezone);
  const override = await emailTemplates.getOverride(e.club.id, 'registration.deadline_reminder');
  for (const reg of e.registrations) {
    if (!reg.user.email) continue;
    const vars: Record<string, string> = {
      prenom: reg.user.firstName,
      activite: e.name,
      ref_activite: refActivite('event'),
      club: e.club.name,
      date_limite: dateLimite,
      lien: url,
      coequipier: '',
      phrase_coequipier: '',
    };
    const mail = renderClubEmail('registration.deadline_reminder', vars, brand, override);
    await dispatch({
      userId: reg.user.id,
      clubId: e.club.id,
      category: 'MY_REGISTRATIONS',
      type: 'registration.deadline_reminder',
      title: 'La clôture des inscriptions approche',
      body: `Dernier délai pour modifier ton inscription à « ${e.name} » : ${dateLimite}.`,
      url,
      email: { to: reg.user.email, subject: mail.subject, html: mail.html, text: mail.text },
      preferPush: true,
      // Mis de côté (2026-07-29, demande Emil) : ce mail créait de la confusion sur des
      // events sans enjeu (ex. portes ouvertes gratuites). Cloche/push restent actifs ;
      // réactivation = retirer allowChannels ci-dessous.
      allowChannels: { email: false },
    });
  }
}

export async function notifyTournamentUpcomingReminder(tournamentId: string, window: 'J-1' | 'H-2'): Promise<void> {
  const t = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    include: {
      club: { select: EMAIL_CLUB_SELECT },
      registrations: {
        // Une paire qui a annoncé son absence n'a pas à être rappelée.
        where: { status: 'CONFIRMED', OR: [{ participationAnswer: null }, { participationAnswer: { not: 'DECLINED' } }] },
        include: {
          captain: { select: { id: true, email: true, firstName: true, lastName: true } },
          partner: { select: { id: true, email: true, firstName: true, lastName: true } },
        },
      },
    },
  });
  if (!t || !isPublished(t.status) || t.registrations.length === 0) return;
  const brand = brandFromClub(t.club);
  const url = clubAppUrl(t.club.slug, `/tournois/${t.id}`);
  const override = await emailTemplates.getOverride(t.club.id, 'registration.upcoming_reminder');
  const zone = t.club.timezone || 'Europe/Paris';
  const today = DateTime.now().setZone(zone).startOf('day');
  for (const reg of t.registrations) {
    // ⚠️ Une paire CONVOQUÉE a sa propre heure : lui rappeler celle du tournoi la ferait venir
    // trop tôt, en contredisant sa convocation.
    let dateLabel = formatDateRangeFr(t.startTime, t.endTime, t.club.timezone);
    let delai = window === 'H-2' ? 'dans 2 heures' : 'demain';
    if (reg.convocationSentFor) {
      const day = DateTime.fromJSDate(reg.convocationSentFor, { zone }).startOf('day');
      const days = Math.round(day.diff(today, 'days').days);
      if (days !== 0 && days !== 1) continue; // tournoi sur plusieurs jours : pas encore son tour
      delai = days === 0 ? "aujourd'hui" : 'demain';
      dateLabel = formatDateFr(reg.convocationSentFor, t.club.timezone);
    }
    const recipients = [
      { user: reg.captain, partner: reg.partner },
      { user: reg.partner, partner: reg.captain },
    ];
    for (const { user, partner } of recipients) {
      if (!user.email) continue;
      const coequipier = fullName(partner);
      const vars: Record<string, string> = {
        prenom: user.firstName,
        activite: t.name,
        ref_activite: refActivite('tournament'),
        club: t.club.name,
        date: dateLabel,
        delai,
        lien: url,
        coequipier,
        phrase_coequipier: coequipier ? ` Vous êtes inscrit·e en binôme avec ${coequipier}.` : '',
      };
      const mail = renderClubEmail('registration.upcoming_reminder', vars, brand, override);
      await dispatch({
        userId: user.id,
        clubId: t.club.id,
        category: 'MY_REGISTRATIONS',
        type: 'registration.upcoming_reminder',
        title: `C'est ${delai}`,
        body: `« ${t.name} », c'est ${delai} — ${dateLabel}.`,
        url,
        email: { to: user.email, subject: mail.subject, html: mail.html, text: mail.text },
        preferPush: true,
      });
    }
  }
}

export async function notifyEventUpcomingReminder(eventId: string, window: 'J-1' | 'H-2'): Promise<void> {
  const e = await prisma.clubEvent.findUnique({
    where: { id: eventId },
    include: {
      club: { select: EMAIL_CLUB_SELECT },
      registrations: {
        where: { status: 'CONFIRMED' },
        include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
      },
    },
  });
  if (!e || !isPublished(e.status) || e.registrations.length === 0) return;
  const brand = brandFromClub(e.club);
  const url = clubAppUrl(e.club.slug, `/events/${e.id}`);
  const dateLabel = formatDateRangeFr(e.startTime, e.endTime, e.club.timezone);
  const delai = window === 'H-2' ? 'dans 2 heures' : 'demain';
  const override = await emailTemplates.getOverride(e.club.id, 'registration.upcoming_reminder');
  for (const reg of e.registrations) {
    if (!reg.user.email) continue;
    const vars: Record<string, string> = {
      prenom: reg.user.firstName,
      activite: e.name,
      ref_activite: refActivite('event'),
      club: e.club.name,
      date: dateLabel,
      delai,
      lien: url,
      coequipier: '',
      phrase_coequipier: '',
    };
    const mail = renderClubEmail('registration.upcoming_reminder', vars, brand, override);
    await dispatch({
      userId: reg.user.id,
      clubId: e.club.id,
      category: 'MY_REGISTRATIONS',
      type: 'registration.upcoming_reminder',
      title: window === 'H-2' ? "C'est dans 2 heures" : "C'est demain",
      body: `« ${e.name} », c'est ${delai} — ${dateLabel}.`,
      url,
      email: { to: reg.user.email, subject: mail.subject, html: mail.html, text: mail.text },
      preferPush: true,
    });
  }
}
