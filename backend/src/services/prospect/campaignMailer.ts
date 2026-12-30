import nodemailer from 'nodemailer';
import { isSelfHosted } from '../../utils/operator';

// ⚠️ INVARIANT : la campagne de prospection et l'application ne partagent JAMAIS un compte
// d'envoi. Resend (le fournisseur de `SMTP_*`) interdit le démarchage à froid et suspend le
// compte fautif — ce compte est celui qui délivre les codes d'inscription et les
// confirmations de réservation des vrais clubs. La campagne part d'une boîte OVH dédiée.
// Ce module ne lit donc QUE les variables `CAMPAIGN_SMTP_*` et ne se replie sur rien.

// Les lettres de prospection sont signées de notre nom : jamais depuis une installation tierce.
const HOST = () => (isSelfHosted() ? undefined : process.env.CAMPAIGN_SMTP_HOST);
const FROM = () => process.env.CAMPAIGN_SMTP_FROM || 'Palova <contact@palova.fr>';

export function campaignMailerReady(): boolean {
  return !!HOST();
}

export interface CampaignMail {
  to: string;
  subject: string;
  html?: string;
  text: string;
  headers?: Record<string, string>;
}

export async function sendCampaignMail(mail: CampaignMail): Promise<void> {
  const host = HOST();
  if (!host) throw new Error('CAMPAIGN_SMTP_NOT_CONFIGURED');
  const port = Number(process.env.CAMPAIGN_SMTP_PORT || 587);
  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: process.env.CAMPAIGN_SMTP_USER
      ? { user: process.env.CAMPAIGN_SMTP_USER, pass: process.env.CAMPAIGN_SMTP_PASS }
      : undefined,
    connectionTimeout: 8000,
    greetingTimeout: 5000,
    socketTimeout: 15000,
  });
  await transporter.sendMail({ from: FROM(), ...mail });
}
