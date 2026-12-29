/**
 * Miroir client de `backend/src/utils/guests.ts`.
 *
 * Un invité est un joueur inscrit par le comptoir SANS email (réservation par téléphone) : son
 * adresse est de synthèse, sur un domaine réservé qui n'a pas de boîte aux lettres. Le client
 * s'en sert pour afficher la pastille « invité » et pour ne jamais proposer de le prévenir.
 *
 * ⚠️ Gardé aligné par `__tests__/lib/booking/guests.test.ts`, qui LIT le fichier backend.
 */
export const GUEST_EMAIL_DOMAIN = 'invites.palova.invalid';

export function isGuestEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return email.trim().toLowerCase().endsWith(`@${GUEST_EMAIL_DOMAIN}`);
}
