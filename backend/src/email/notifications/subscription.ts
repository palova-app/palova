import { prisma } from '../../db/prisma';
import { dispatch } from '../../services/notification/dispatcher';
import { clubAppUrl, formatDateFr } from '../links';
import { sendMail } from '../mailer';
import { renderClubEmail, brandFromClub } from '../registry';
import { emailTemplates } from '../../services/club/emailTemplate.service';
import { EMAIL_CLUB_SELECT } from './shared';

// -------------------------------------------------------------- Abonnements

/**
 * Avis de reconduction d'un abonnement (art. L215-1 du code de la consommation).
 *
 * L'email part par `sendMail` DIRECTEMENT, hors du dispatcher, pour deux raisons de fond —
 * ce n'est pas une notification de confort mais une information précontractuelle dont le
 * défaut fait tomber l'engagement (cf. la passe de sortie libre du job de rappels) :
 *
 *  1. ⚠️ NE JAMAIS le faire passer par `dispatch({ preferPush: true })`. Le mécanisme de
 *     rappels push-prioritaires supprime l'email dès que le destinataire a un push actif ;
 *     ici il supprimerait la preuve ÉCRITE qu'exige la loi. Cloche et push sont des
 *     COMPLÉMENTS, jamais des substituts.
 *  2. Le canal EMAIL du dispatcher est soumis aux préférences du membre, qui peut l'avoir
 *     coupé. Un avis légal ne s'y soumet pas — même logique que les emails de cycle de vie
 *     du club (`clubJanitor.job.ts`) et de facturation plateforme (`billingEmails.ts`).
 *
 * Lève si l'envoi échoue : l'appelant ne doit PAS tracer une preuve qui n'existe pas, et
 * une échéance franchie sans avis ouvre la sortie libre — le repli joue en faveur de l'abonné.
 */
export async function notifySubscriptionRenewalNotice(subscriptionId: string): Promise<void> {
  const sub = await prisma.subscription.findUnique({
    where: { id: subscriptionId },
    include: {
      user: { select: { id: true, email: true, firstName: true } },
      plan: { select: { name: true } },
      club: { select: EMAIL_CLUB_SELECT },
    },
  });
  if (!sub?.renewalDeadlineAt || !sub.user?.email) return;

  const deadline = sub.renewalDeadlineAt;
  // Date limite de refus = la VEILLE de la reconduction. Annoncer l'instant de reconduction
  // lui-même serait ambigu (« jusqu'au 1er septembre 00h00 » se lit comme tout le 1er).
  const dayBefore = new Date(deadline.getTime() - 86_400_000);
  // ⚠️ `/me/abonnements` n'existe pas : le lien de l'avis légal — celui par lequel l'abonné
  // refuse la reconduction avant l'échéance — tombait en 404. Les abonnements vivent dans
  // l'onglet Portefeuille du profil, qui porte l'arrêt en ligne.
  const url = clubAppUrl(sub.club.slug, '/me/profile?tab=portefeuille');
  const priceLabel = Number(sub.periodPriceSnapshot).toLocaleString('fr-FR', { minimumFractionDigits: 2 }) + ' €';
  const override = await emailTemplates.getOverride(sub.club.id, 'subscription.renewal_notice');
  const mail = renderClubEmail('subscription.renewal_notice', {
    prenom: sub.user.firstName,
    offre: sub.plan.name,
    club: sub.club.name,
    date_reconduction: formatDateFr(deadline, sub.club.timezone),
    date_limite_refus: formatDateFr(dayBefore, sub.club.timezone),
    prix_periode: priceLabel,
    lien: url,
  }, brandFromClub(sub.club), override);

  await sendMail({ to: sub.user.email, subject: mail.subject, html: mail.html, text: mail.text });

  // Preuve écrite APRÈS l'envoi réussi : `renewalNoticeSentFor` n'est jamais remis à zéro,
  // l'avis d'une période ancienne doit rester opposable des années plus tard.
  await prisma.subscription.update({
    where: { id: sub.id },
    data: { renewalNoticeSentFor: deadline, renewalNoticeSentAt: new Date() },
  });

  // Cloche + push : rappel de confort, soumis aux préférences, SANS payload email (il est
  // déjà parti). Un échec ici ne remet pas en cause l'avis — `dispatch` ne lève jamais.
  await dispatch({
    userId: sub.userId,
    clubId: sub.club.id,
    category: 'PAYMENTS',
    type: 'subscription.renewal_notice',
    title: 'Reconduction de votre abonnement',
    body: `Votre abonnement ${sub.plan.name} sera reconduit le ${formatDateFr(deadline, sub.club.timezone)} pour ${priceLabel}.`,
    url,
    data: { subscriptionId: sub.id },
  });
}
