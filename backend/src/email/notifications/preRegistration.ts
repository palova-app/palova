import { ClubRole } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { dispatch } from '../../services/notification/dispatcher';
import { clubAppUrl } from '../links';
import { sendMail } from '../mailer';
import { renderClubEmail, brandFromClub } from '../registry';
import { emailTemplates } from '../../services/club/emailTemplate.service';
import { euroLabel } from '../../utils/money';
import { EMAIL_CLUB_SELECT } from './shared';

// ------------------------------------------------------------------- Pré-inscriptions

export async function loadPreRegistration(id: string) {
  return prisma.offerPreRegistration.findUnique({
    where: { id },
    select: {
      id: true, status: true, comment: true, decisionNote: true,
      user: { select: { id: true, firstName: true, lastName: true, email: true } },
      plan: { select: { name: true, periodPrice: true } },
      packageTemplate: { select: { name: true, price: true } },
      club: { select: { ...EMAIL_CLUB_SELECT, preRegistrationEmail: true } },
    },
  });
}

/**
 * Nouvelle demande → au club : cloche aux OWNER/ADMIN/STAFF, et email à l'adresse du club
 * SEULEMENT si l'option est allumée (`Club.preRegistrationEmail`, éteinte par défaut : un
 * club actif recevrait sinon une rafale ; la ligne « À traiter » du tableau de bord suffit).
 */
export async function notifyPreRegistrationCreated(id: string): Promise<void> {
  const r = await loadPreRegistration(id);
  if (!r) return;
  const offre = r.plan?.name ?? r.packageTemplate?.name ?? 'une offre';
  const joueur = `${r.user.firstName} ${r.user.lastName}`.trim();
  const url = clubAppUrl(r.club.slug, '/admin/members#pre-inscriptions');
  const staff = await prisma.clubMember.findMany({
    where: { clubId: r.club.id, role: { in: [ClubRole.OWNER, ClubRole.ADMIN, ClubRole.STAFF] } },
    select: { userId: true },
  });
  for (const s of staff) {
    await dispatch({
      userId: s.userId, clubId: r.club.id, category: 'ORGANIZER', type: 'preregistration.new',
      title: 'Nouvelle pré-inscription', body: `${joueur} demande « ${offre} ».`, url, email: null,
    });
  }
  const to = r.club.contactEmail || r.club.legalEmail;
  if (!r.club.preRegistrationEmail || !to) return;
  const override = await emailTemplates.getOverride(r.club.id, 'preregistration.new');
  const mail = renderClubEmail('preregistration.new', {
    joueur, offre, commentaire: r.comment ?? '', club: r.club.name, lien: url,
  }, brandFromClub(r.club), override);
  await sendMail({ to, subject: mail.subject, html: mail.html, text: mail.text });
}

/** Demande tranchée → au joueur : cloche + email, à l'acceptation (« réglez au club ») comme au refus. */
export async function notifyPreRegistrationDecided(id: string): Promise<void> {
  const r = await loadPreRegistration(id);
  if (!r || !r.user.email) return;
  if (r.status !== 'ACCEPTED' && r.status !== 'REFUSED') return;
  const offre = r.plan?.name ?? r.packageTemplate?.name ?? 'une offre';
  const price = r.plan?.periodPrice ?? r.packageTemplate?.price;
  const prix = price != null ? euroLabel(Math.round(Number(price) * 100)) : '';
  const accepted = r.status === 'ACCEPTED';
  const type = accepted ? 'preregistration.accepted' : 'preregistration.refused';
  const url = clubAppUrl(r.club.slug, '/club');
  const override = await emailTemplates.getOverride(r.club.id, type);
  const mail = renderClubEmail(type, accepted
    ? { prenom: r.user.firstName, offre, prix, club: r.club.name, lien: url }
    : { prenom: r.user.firstName, offre, mot_du_club: r.decisionNote ?? '', club: r.club.name },
  brandFromClub(r.club), override);
  await dispatch({
    userId: r.user.id, clubId: r.club.id, category: 'MY_REGISTRATIONS', type,
    title: accepted ? 'Demande acceptée' : 'Demande non retenue',
    body: accepted
      ? `« ${offre} » : réglez ${prix} à l'accueil du club.`
      : `Le club n'a pas retenu votre demande « ${offre} ».`,
    url,
    email: { to: r.user.email, subject: mail.subject, html: mail.html, text: mail.text },
  });
}
