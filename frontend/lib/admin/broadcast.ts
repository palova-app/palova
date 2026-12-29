/**
 * Le corps de l'éditeur riche contient-il un vrai contenu ?
 * L'éditeur TipTap émet toujours du markup (`<p></p>` même vide) — un simple
 * `.trim()` ne suffit pas. Le serveur exige du texte pour la notification.
 */
export function broadcastHasContent(html: string): boolean {
  const text = html
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > 0;
}

/**
 * Temporaire : l'envoi par email d'une diffusion est **grisé/désactivé** tant que le SMTP /
 * provider transactionnel n'est pas dimensionné pour le volume (cf. limites OVH ~200 mails/h).
 * Le serveur bloque aussi toute demande email. Une activation nécessite un chantier dédié
 * (file d'envoi, quotas partagés et retours fournisseur), pas une simple bascule ici.
 */
export const EMAIL_BROADCAST_ENABLED = false;

/** Canaux d'un envoi de diffusion. `push` est couplé à `inApp` (jamais de push sans cloche). */
export interface BroadcastChannels {
  email: boolean;
  inApp: boolean;
  push: boolean;
}

/** Applique le couplage : décocher la cloche coupe aussi le push. */
export function coupleChannels(c: BroadcastChannels): BroadcastChannels {
  return { ...c, push: c.push && c.inApp };
}

/** Au moins un canal effectif (push seul impossible car couplé à la cloche). */
export function hasAnyChannel(c: BroadcastChannels): boolean {
  return c.email || c.inApp;
}

export interface BroadcastRecipient { userId: string; name: string }
export interface BroadcastEmailCapacity {
  enabled: boolean; dailyLimit: number | null; monthlyLimit: number | null;
  available: number; providerRemaining: number | null;
}
export interface BroadcastAudience {
  total: number; email: number; inApp: number; push: number; excluded: number;
  emailUnavailable: number; emailConsentMissing: number; ignored: number;
  emailCapacity: BroadcastEmailCapacity;
}
export interface BroadcastDelivery {
  state: 'PROCESSING' | 'COMPLETED' | 'PARTIAL' | 'INCOMPLETE';
  channels: BroadcastChannels; total: number; processed: number;
  inAppCreated: number; pushAttempted: number; emailAttempted: number; failed: number; skipped: number;
}

export interface BroadcastDraft {
  title: string; body: string; url: string;
  kind: 'INFO' | 'COMMERCIAL'; recipients: BroadcastRecipient[] | null;
}
export function broadcastDraftKey(clubId: string, userId: string): string {
  return `palova:broadcast-draft:${clubId}:${userId}`;
}
export function readBroadcastDraft(key: string): BroadcastDraft | null {
  try {
    const d = JSON.parse(localStorage.getItem(key) || 'null');
    if (!d || typeof d.title !== 'string' || typeof d.body !== 'string' || typeof d.url !== 'string'
      || !['INFO', 'COMMERCIAL'].includes(d.kind)
      || !(d.recipients === null || Array.isArray(d.recipients) && d.recipients.every((r: BroadcastRecipient) => r && typeof r.userId === 'string' && typeof r.name === 'string'))) return null;
    return d;
  } catch { return null; }
}

export function broadcastDeliveryLabel(delivery?: BroadcastDelivery | null): string {
  if (!delivery) return 'Suivi indisponible pour cet ancien message';
  if (delivery.state === 'PROCESSING') return `Traitement non terminé · ${delivery.processed}/${delivery.total}`;
  if (delivery.state === 'INCOMPLETE') return `Traitement interrompu · ${delivery.processed}/${delivery.total}`;
  if (delivery.failed > 0) return `Terminé avec ${delivery.failed} échec${delivery.failed > 1 ? 's' : ''}`;
  return 'Traitement terminé';
}
export const BROADCAST_RECIPIENTS_KEY = 'palova:broadcast-recipients';

/** Dépose la sélection de la liste des membres pour le composer (jamais l'URL — 200 ids n'y tiennent pas). */
export function storePendingRecipients(list: BroadcastRecipient[]): void {
  try { sessionStorage.setItem(BROADCAST_RECIPIENTS_KEY, JSON.stringify(list)); } catch { /* stockage plein/privé */ }
}

/** Lit ET consomme la sélection (one-shot : un refresh du composer ne re-cible pas par surprise). */
export function readPendingRecipients(): BroadcastRecipient[] | null {
  try {
    const raw = sessionStorage.getItem(BROADCAST_RECIPIENTS_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(BROADCAST_RECIPIENTS_KEY);
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch { return null; }
}
