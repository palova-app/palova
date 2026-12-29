import nodemailer from 'nodemailer';
import { Brand, PALOVA_BRAND } from './templates/layout';
import { buildVerificationEmail, buildPasswordResetEmail } from './templates/emails';
import { platformAsset } from './links';
import { NO_MAIL_DOMAIN } from './noMail';
import { GUEST_EMAIL_DOMAIN } from '../utils/guests';

const FROM = process.env.SMTP_FROM || 'Palova <noreply@palova.fr>';

// Marque Palova pour les emails plateforme : logo en URL absolue (atteignable depuis un client
// mail), politique de confidentialité de la PLATEFORME (ici le responsable de traitement est
// Palova, pas un club) et raison de réception. Pas de désabonnement : ces envois sont
// transactionnels (code de validation, réinitialisation), on ne s'en désabonne pas.
export const PALOVA_BRAND_EMAIL: Brand = {
  ...PALOVA_BRAND,
  logoUrl: platformAsset('/icon-192.png'),
  privacyUrl: platformAsset('/confidentialite'),
  receiptNote: 'Vous recevez cet email suite à une demande faite sur Palova avec cette adresse.',
};

// Transport SMTP si configuré (prod), sinon null → fallback console (dev).
// Timeouts explicites : sans eux, nodemailer attend jusqu'à 2 min (défaut connectionTimeout)
// avant d'abandonner un hôte injoignable — un SMTP en panne/filtré bloquerait alors toute
// notification best-effort qui l'attend pour un temps déraisonnable.
const transporter = process.env.SMTP_HOST
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      connectionTimeout: 8000,
      greetingTimeout: 5000,
      socketTimeout: 10000,
    })
  : null;

/** En dev sans SMTP, on peut renvoyer le code dans la réponse API pour tester sans email réel. */
export const emailDevMode = !process.env.SMTP_HOST && process.env.NODE_ENV !== 'production';

// ⚠️ INVARIANT : on n'écrit JAMAIS à une boîte qu'on sait inexistante.
// L'écosystème de démonstration (`prisma/seed-prod-demo.ts`) peuple la VRAIE base de centaines
// de comptes `@demo.palova.fr` inscrits à des animations, des tournois et des réservations. Le
// job de rappels leur écrivait comme à n'importe quel joueur, toutes les 15 minutes, par salves
// d'une dizaine d'emails (constaté le 2026-08-08). Le domaine n'a pas de MX : chaque envoi reste
// « Delivery Delayed » des heures chez le prestataire puis rebondit — et c'est la réputation du
// domaine qui délivre les VRAIS codes de validation qui s'abîme.
// Le filtre vit ici, au transport, et pas dans le job : toutes les surfaces (rappels, diffusions,
// notifications de chat, factures, support) passent par `sendMail` — une seule porte à tenir.
const DEMO_EMAIL_DOMAIN = 'demo.palova.fr';

/** ⚠️ Ces TROIS domaines sont bloqués EN DUR : `EMAIL_BLOCKED_DOMAINS` ne fait qu'AJOUTER à
 *  la liste. Un réglage d'environnement ne doit pas pouvoir rouvrir la vanne sans que personne
 *  ne le voie.
 *  ⚠️ Les deux domaines de synthèse répondent à DEUX cas distincts d'un joueur sans adresse, et
 *  ils coexistent (décision d'Emil) : `NO_MAIL_DOMAIN` porte le licencié IMPORTÉ du fichier
 *  adhérents (cf. `email/noMail.ts`), `GUEST_EMAIL_DOMAIN` l'INVITÉ créé au comptoir, qui
 *  laisse un téléphone (cf. `utils/guests.ts`). Aucun des deux n'a de MX ni ne peut appartenir
 *  à personne (RFC 2606). */
const BLOCKED_DOMAINS = [
  DEMO_EMAIL_DOMAIN,
  NO_MAIL_DOMAIN,
  GUEST_EMAIL_DOMAIN,
  ...(process.env.EMAIL_BLOCKED_DOMAINS || '').split(',').map((d) => d.trim().toLowerCase()).filter(Boolean),
];

/** Vrai si l'adresse vise un domaine sans boîte aux lettres — sous-domaines compris. */
export function isUndeliverable(address: string): boolean {
  const at = String(address).lastIndexOf('@');
  if (at < 0) return false;
  const domain = String(address).slice(at + 1).trim().toLowerCase().replace(/>$/, '');
  return BLOCKED_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`));
}

/** Destinataires réellement joignables, ou `null` s'il n'en reste aucun (rien à envoyer). */
function deliverable(to: string | string[]): string | string[] | null {
  const kept = (Array.isArray(to) ? to : [to]).filter((a) => {
    if (!isUndeliverable(a)) return true;
    console.log(`[mailer] destinataire injoignable ignoré (domaine de démonstration) : ${a}`);
    return false;
  });
  if (kept.length === 0) return null;
  return Array.isArray(to) ? kept : kept[0];
}

export interface MailInput {
  /** Destinataire(s). Un email par appel = un destinataire (on personnalise par joueur). */
  to: string | string[];
  subject: string;
  /** Corps HTML (emails « jolis »). Optionnel : nodemailer envoie aussi le repli texte. */
  html?: string;
  /** Repli texte brut, toujours fourni (clients sans HTML, délivrabilité). */
  text: string;
  /** En-têtes SMTP additionnels (ex. `List-Unsubscribe` des diffusions). */
  headers?: Record<string, string>;
}

/** Envoi générique. En dev sans SMTP configuré, logge au lieu d'envoyer. */
export async function sendMail({ to, subject, html, text, headers }: MailInput): Promise<void> {
  const rcpts = deliverable(to);
  if (!rcpts) return;
  if (!transporter) {
    const rcpt = Array.isArray(rcpts) ? rcpts.join(', ') : rcpts;
    console.log(`[mailer:dev] → ${rcpt} | ${subject}`);
    return;
  }
  await transporter.sendMail({ from: FROM, to: rcpts, subject, html, text, headers });
}

export async function sendVerificationEmail(to: string, code: string): Promise<void> {
  if (isUndeliverable(to)) return;
  if (!transporter) {
    // Fallback dev : pas d'envoi réel, on logge le code.
    console.log(`[mailer:dev] Code de validation pour ${to} : ${code}`);
    return;
  }
  const mail = buildVerificationEmail(code, PALOVA_BRAND_EMAIL);
  await transporter.sendMail({ from: FROM, to, subject: mail.subject, html: mail.html, text: mail.text });
}

export async function sendPasswordResetEmail(to: string, code: string): Promise<void> {
  if (isUndeliverable(to)) return;
  if (!transporter) {
    // Fallback dev : pas d'envoi réel, on logge le code.
    console.log(`[mailer:dev] Code de réinitialisation pour ${to} : ${code}`);
    return;
  }
  const mail = buildPasswordResetEmail(code, PALOVA_BRAND_EMAIL);
  await transporter.sendMail({ from: FROM, to, subject: mail.subject, html: mail.html, text: mail.text });
}
