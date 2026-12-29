// backend/src/services/platform/contactSpam.ts
// Signes de robot sur le formulaire public /contact (prospects), EN PLUS du pot de miel et de
// la limitation par IP de routes/contact.ts.
//
// Pourquoi (2026-12-07) : une « demande de démo » est arrivée à 4 h 39 depuis une adresse
// jetable (@lemail.my.id), club vide, avec notre propre accroche recopiée et un lien de
// téléchargement (dropshare) — un robot qui avait laissé le pot de miel vide.
//
// ⚠️ Aucun signe ne suffit SEUL à jeter une demande : un prospect peut coller le site de son club,
// un onglet ouvert avant un déploiement n'envoie pas encore le chrono. Un signe = la demande part
// quand même, marquée ; deux signes ou plus = écartée (200 muet, comme le pot de miel).

/** Domaines d'adresses jetables (liste courte : les plus courants + celui vu le 2026-12-07). */
const DISPOSABLE_DOMAINS = new Set([
  'yopmail.com', 'yopmail.fr', 'yopmail.net', 'mailinator.com', 'guerrillamail.com', 'guerrillamail.net',
  'sharklasers.com', 'grr.la', '10minutemail.com', '10minutemail.net', 'temp-mail.org', 'tempmail.com',
  'tempmail.net', 'trashmail.com', 'trashmail.fr', 'getnada.com', 'maildrop.cc', 'dispostable.com',
  'mohmal.com', 'emailondeck.com', 'fakeinbox.com', 'throwawaymail.com', 'jetable.org', 'mailnesia.com',
  'tempail.com', 'mintemail.com', 'spamgourmet.com', 'mytemp.email', 'lemail.my.id',
]);
/** Suffixes de sous-domaines gratuits qu'aucun club français n'utilise comme adresse. */
const DISPOSABLE_SUFFIXES = ['.my.id'];

/** Un vrai visiteur met plus de 3 s à remplir nom, e-mail et message. */
export const MIN_FILL_MS = 3000;

const LINK_RE = /https?:\/\/|www\./i;

export function isDisposableEmail(email: string): boolean {
  const domain = email.trim().toLowerCase().split('@').pop() ?? '';
  return DISPOSABLE_DOMAINS.has(domain) || DISPOSABLE_SUFFIXES.some((s) => domain.endsWith(s));
}

/**
 * Liste lisible des signes de robot. `elapsedMs` = temps écoulé entre l'affichage du formulaire et
 * l'envoi, posé par le navigateur ; absent si la requête n'est pas partie d'un de nos formulaires.
 */
export function contactSpamSignals(input: { email: string; message: string; elapsedMs?: number }): string[] {
  const signals: string[] = [];
  if (input.elapsedMs === undefined) signals.push('envoyé sans afficher le formulaire');
  else if (input.elapsedMs < MIN_FILL_MS) signals.push('formulaire rempli en moins de 3 s');
  if (isDisposableEmail(input.email)) signals.push('adresse e-mail jetable');
  if (LINK_RE.test(input.message)) signals.push('lien dans le message');
  return signals;
}

/** Deux signes ou plus : la demande est écartée sans prévenir l'expéditeur. */
export const isContactSpam = (signals: string[]): boolean => signals.length >= 2;

/** Lit le chrono envoyé par le formulaire (chaîne multipart) ; absent ou illisible → undefined. */
export function parseElapsed(raw: unknown): number | undefined {
  if (typeof raw !== 'string' || !/^\d{1,9}$/.test(raw.trim())) return undefined;
  return Number(raw.trim());
}
