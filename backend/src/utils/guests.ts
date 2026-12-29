/**
 * Un « invité » est un joueur que le comptoir inscrit SANS email : la réservation par téléphone
 * d'un non-membre, le cas le plus banal d'un guichet de club.
 *
 * `User.email` étant NOT NULL UNIQUE, on lui fabrique une adresse sur un domaine RÉSERVÉ
 * (RFC 2606 : un nom en `.invalid` ne peut appartenir à personne, jamais) — et ce domaine est
 * refusé au TRANSPORT (cf. `BLOCKED_DOMAINS` de `email/mailer.ts`), donc rien ne partira jamais
 * dessus et aucun rebond n'abîmera la réputation du domaine qui délivre les vrais emails.
 *
 * ⚠️ Point de passage UNIQUE : personne ne reconstruit ce domaine à la main. Miroir client :
 * `frontend/lib/booking/guests.ts`, gardé aligné par `frontend/__tests__/lib/booking/guests.test.ts`.
 */
export const GUEST_EMAIL_DOMAIN = 'invites.palova.invalid';

/** Adresse de synthèse d'un invité. `seed` doit être unique (un identifiant suffit). */
export function guestEmail(seed: string): string {
  return `invite-${seed}@${GUEST_EMAIL_DOMAIN}`;
}

/** Vrai si cette adresse est une adresse de synthèse d'invité (casse et espaces indifférents). */
export function isGuestEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return email.trim().toLowerCase().endsWith(`@${GUEST_EMAIL_DOMAIN}`);
}
