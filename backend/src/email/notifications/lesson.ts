import { prisma } from '../../db/prisma';
import { dispatch } from '../../services/notification/dispatcher';
import { clubAppUrl, formatDateRangeFr } from '../links';
import { renderClubEmail, brandFromClub } from '../registry';
import { emailTemplates } from '../../services/club/emailTemplate.service';
import { coachDisplay } from '../../services/lesson/coach.service';
import { EMAIL_CLUB_SELECT, PlayerAction, fullName, notifyOrganizers, playerNotifContent, refActivite, typeActivite } from './shared';

// ------------------------------------------------------------------- Cours (Lesson)

/**
 * Charge un LessonEnrollment avec tout le contexte nécessaire pour les emails.
 * Un enrollment peut être sur une lesson individuelle (lessonId) OU sur une série (seriesId).
 * Les deux cas sont gérés : on déduit club/coach/date depuis la source disponible.
 */
export async function loadLessonEnrollment(enrollmentId: string) {
  return prisma.lessonEnrollment.findUnique({
    where: { id: enrollmentId },
    include: {
      lesson: {
        include: {
          coach: { select: { name: true, user: { select: { firstName: true, lastName: true } } } },
          reservation: { select: { startTime: true, endTime: true } },
          club: { select: EMAIL_CLUB_SELECT },
        },
      },
      series: {
        include: {
          coach: { select: { name: true, user: { select: { firstName: true, lastName: true } } } },
          club: { select: EMAIL_CLUB_SELECT },
        },
      },
      user: { select: { id: true, email: true, firstName: true, lastName: true } },
    },
  });
}

export type LessonEnrollmentLoaded = NonNullable<Awaited<ReturnType<typeof loadLessonEnrollment>>>;

/**
 * Construit le contexte commun (club, brand, dateLabel, url, activityName) à partir
 * d'un enrollment chargé — gère le cas lesson ET le cas series-only.
 */
export function lessonEmailContext(enr: LessonEnrollmentLoaded) {
  const club = enr.lesson?.club ?? enr.series?.club;
  if (!club) return null;

  const brand = brandFromClub(club);
  const coachName = (enr.lesson?.coach ? coachDisplay(enr.lesson.coach).name : null)
    ?? (enr.series?.coach ? coachDisplay(enr.series.coach).name : null);
  const activityName = coachName ? `Cours — ${coachName}` : 'Cours';

  let dateLabel: string;
  let url: string;

  if (enr.lesson) {
    const res = enr.lesson.reservation;
    dateLabel = formatDateRangeFr(res.startTime, res.endTime, club.timezone);
    url = clubAppUrl(club.slug, `/cours/${enr.lessonId}`);
  } else {
    // Inscription sur série uniquement — pas de séance unique de référence.
    dateLabel = ''; // la date précise n'est pas connue sans occurrence
    // Faute de page de séance, on ouvre SON agenda (où l'inscription figure), pas le
    // catalogue `/events`, qui ne dit rien de l'inscription dont parle la notification.
    url = clubAppUrl(club.slug, '/me/reservations');
  }

  return { club, brand, activityName, dateLabel, url };
}

export async function sendLessonPlayerEmail(enr: LessonEnrollmentLoaded, action: PlayerAction): Promise<void> {
  if (!enr.user.email) return;
  const ctx = lessonEmailContext(enr);
  if (!ctx) return;

  const emailType = `registration.${action}`;
  const override = await emailTemplates.getOverride(ctx.club.id, emailType);
  const mail = renderClubEmail(emailType, {
    prenom: enr.user.firstName,
    activite: ctx.activityName,
    ref_activite: refActivite('lesson'),
    type_activite: typeActivite('lesson'),
    club: ctx.club.name,
    date: ctx.dateLabel,
    lien: ctx.url,
    coequipier: '',
    phrase_coequipier: '',
  }, ctx.brand, override);
  const notifType =
    action === 'confirmed'
      ? 'registration.confirmed'
      : action === 'waitlisted'
        ? 'registration.waitlisted'
        : action === 'promoted'
          ? 'registration.promoted'
          : 'registration.cancelled';
  const { title, body } = playerNotifContent(action, ctx.activityName);
  await dispatch({
    userId: enr.user.id,
    clubId: ctx.club.id,
    category: 'MY_REGISTRATIONS',
    type: notifType,
    title,
    body,
    url: ctx.url,
    email: { to: enr.user.email, subject: mail.subject, html: mail.html, text: mail.text },
  });
}

export async function notifyLessonEnrollment(enrollmentId: string): Promise<void> {
  const enr = await loadLessonEnrollment(enrollmentId);
  if (!enr) return;
  const action: PlayerAction = enr.status === 'WAITLISTED' ? 'waitlisted' : 'confirmed';
  await sendLessonPlayerEmail(enr, action);
  const ctx = lessonEmailContext(enr);
  if (!ctx) return;

  // Comptage des CONFIRMED dans le conteneur (lesson ou series)
  const confirmedCount = enr.lessonId
    ? await prisma.lessonEnrollment.count({ where: { lessonId: enr.lessonId, status: 'CONFIRMED' } })
    : enr.seriesId
      ? await prisma.lessonEnrollment.count({ where: { seriesId: enr.seriesId, status: 'CONFIRMED' } })
      : null;

  await notifyOrganizers({
    clubId: ctx.club.id,
    brand: ctx.brand,
    slug: ctx.club.slug,
    activityType: 'lesson',
    activityName: ctx.activityName,
    kind: 'registration',
    playerNames: fullName(enr.user),
    statusLabel: action === 'waitlisted' ? "en liste d'attente" : 'confirmée',
    confirmedCount,
  });
}

export async function notifyLessonCancellation(enrollmentId: string): Promise<void> {
  const enr = await loadLessonEnrollment(enrollmentId);
  if (!enr) return;
  await sendLessonPlayerEmail(enr, 'cancelled');
  const ctx = lessonEmailContext(enr);
  if (!ctx) return;

  await notifyOrganizers({
    clubId: ctx.club.id,
    brand: ctx.brand,
    slug: ctx.club.slug,
    activityType: 'lesson',
    activityName: ctx.activityName,
    kind: 'cancellation',
    playerNames: fullName(enr.user),
    statusLabel: '',
    confirmedCount: null,
  });
}

export async function notifyLessonPromotion(enrollmentId: string): Promise<void> {
  const enr = await loadLessonEnrollment(enrollmentId);
  if (!enr) return;
  await sendLessonPlayerEmail(enr, 'promoted');
}
