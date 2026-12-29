import { Brand, escapeHtml, renderLayout } from './layout';
import { BuiltEmail } from './moderation';

export interface ProspectSeenEmailInput {
  clubName: string;
  city: string | null;
  /** Date de la dernière lettre envoyée à ce club, déjà mise en forme (ex. « 19 août 2026 »). */
  sentLabel: string | null;
  /** Nombre de jours écoulés depuis cette lettre, ou null si on ne sait pas. */
  daysSinceSent: number | null;
  /** Pages réellement affichées. */
  pages: number;
  contactName: string | null;
  contactPhone: string | null;
  url: string;
  brand: Brand;
}

/**
 * Email aux super-admins : un club prospecté regarde VRAIMENT sa démonstration.
 *
 * ⚠️ « Vraiment » au sens de `services/prospect/realVisit.ts`, jamais « un battement est
 * arrivé » : les bacs à sable de détonation d'URL exécutent du JavaScript, et une alerte au
 * premier battement serait partie trois fois pour trois scanners le 01/09/2026.
 *
 * ⚠️ Cet email part par le mailer de l'APPLICATION (Resend), jamais par le compte de campagne
 * (`sendCampaignMail`, OVH) : il est transactionnel et nous est adressé à nous. La règle
 * habituelle — ne jamais faire partir de la prospection par Resend — ne dit rien contre ça.
 */
export function buildProspectSeenEmail(i: ProspectSeenEmailInput): BuiltEmail {
  const subject = `${i.clubName} regarde votre démo`;

  // Le corps dit quoi FAIRE : cette alerte n'existe que pour déclencher un coup de téléphone.
  const whenPhrase = i.daysSinceSent === null
    ? 'Il a ouvert le lien de la démonstration.'
    : i.daysSinceSent <= 0
      ? 'Il a ouvert le lien de la démonstration aujourd’hui même.'
      : `Votre lettre est partie il y a ${i.daysSinceSent} jour${i.daysSinceSent > 1 ? 's' : ''}.`;

  const introHtml = [
    `<p style="margin:0 0 10px;"><strong>${escapeHtml(i.clubName)}</strong>`,
    i.city ? ` (${escapeHtml(i.city)})` : '',
    ` a parcouru ${i.pages} page${i.pages > 1 ? 's' : ''} de sa démonstration. ${escapeHtml(whenPhrase)}</p>`,
    '<p style="margin:0;">C’est le moment d’appeler : il vient de regarder, il se souvient de vous.</p>',
  ].join('');

  const infoRows: Array<{ label: string; value: string }> = [];
  if (i.contactName) infoRows.push({ label: 'Contact', value: i.contactName });
  // ⚠️ Le téléphone est cliquable : cette alerte se lit sur un téléphone, appeler doit être à
  // un tap. `renderLayout` échappe la valeur, on ne peut pas y glisser de balise — le numéro
  // brut suffit, les clients mail le rendent appelable.
  if (i.contactPhone) infoRows.push({ label: 'Téléphone', value: i.contactPhone });
  if (i.sentLabel) infoRows.push({ label: 'Lettre envoyée le', value: i.sentLabel });
  if (!i.contactPhone) {
    infoRows.push({ label: 'À faire', value: 'Aucun numéro au carnet — trouver qui décroche.' });
  }

  const html = renderLayout({
    brand: i.brand,
    preheader: subject,
    heading: 'Un club vous regarde',
    introHtml,
    infoRows,
    ctaLabel: 'Ouvrir la prospection',
    ctaUrl: i.url,
  });

  const text = [
    `${i.clubName} regarde votre démo`,
    '',
    `${i.clubName}${i.city ? ` (${i.city})` : ''} a parcouru ${i.pages} page${i.pages > 1 ? 's' : ''}.`,
    whenPhrase,
    i.contactName ? `Contact : ${i.contactName}` : '',
    i.contactPhone ? `Téléphone : ${i.contactPhone}` : 'Aucun numéro au carnet.',
    '',
    "C'est le moment d'appeler.",
    '',
    `Prospection : ${i.url}`,
  ].filter(Boolean).join('\n');

  return { subject, html, text };
}
