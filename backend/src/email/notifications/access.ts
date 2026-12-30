import { prisma } from '../../db/prisma';
import { dispatch } from '../../services/notification/dispatcher';
import { formatDateRangeFr } from '../links';
import { renderClubEmail, brandFromClub } from '../registry';
import { emailTemplates } from '../../services/club/emailTemplate.service';
import { EMAIL_CLUB_SELECT, MATCH_SPORT_SELECT, reservationUrl, terrainLabel } from './shared';

/**
 * « Votre code d'accès » : à chaque joueur de la réservation, et à eux seuls.
 * ⚠️ Le code n'est QUE dans l'email : la cloche et l'alerte du téléphone s'affichent écran
 * verrouillé et restent en base, elles renvoient vers la réservation.
 * `window` null = code fixe du club, valable sans horaire.
 */
export async function notifyAccessCode(reservationId: string, code: string, window: { from: Date; to: Date } | null): Promise<void> {
  const resa = await prisma.reservation.findUnique({
    where: { id: reservationId },
    include: {
      user: { select: { id: true, firstName: true, email: true } },
      resource: { select: { name: true, ...MATCH_SPORT_SELECT, club: { select: EMAIL_CLUB_SELECT } } },
      participants: { where: { paymentStatus: { not: 'DUE' } }, include: { user: { select: { id: true, firstName: true, email: true } } } },
    },
  });
  if (!resa || resa.status !== 'CONFIRMED') return;
  const club = resa.resource.club;
  const url = reservationUrl(club.slug, reservationId, { visibility: resa.visibility, sportKey: resa.resource.clubSport?.sport.key });
  const override = await emailTemplates.getOverride(club.id, 'access.code');
  const hour = (d: Date) => new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: club.timezone }).format(d).replace(':', 'h');
  const players = new Map([resa.user, ...resa.participants.map((p) => p.user)].flatMap((u) => (u ? [[u.id, u] as const] : [])));

  for (const user of players.values()) {
    if (!user.email) continue;
    const mail = renderClubEmail('access.code', {
      prenom: user.firstName ?? '',
      code,
      validite: window ? `de ${hour(window.from)} à ${hour(window.to)}` : 'pendant votre réservation',
      terrain: resa.resource.name,
      terrain_label: terrainLabel(resa.resource),
      date: formatDateRangeFr(resa.startTime, resa.endTime, club.timezone),
      club: club.name,
      lien: url,
    }, brandFromClub(club), override);
    await dispatch({
      userId: user.id, clubId: club.id, category: 'MY_GAMES', type: 'access.code',
      title: 'Votre code d\'accès est prêt',
      body: `Il ouvre la porte de ${club.name} pour votre réservation. Retrouvez-le dans votre réservation.`,
      url,
      email: { to: user.email, subject: mail.subject, html: mail.html, text: mail.text },
    });
  }
}
