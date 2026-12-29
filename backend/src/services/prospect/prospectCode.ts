import crypto from 'crypto';

// Alphabet sans les caractères qu'un gérant confondrait en recopiant un code à la main
// (O/0, I/1) — le code voyage dans l'URL, mais il peut aussi être retapé depuis la page
// « sur invitation » quand le lien a été transféré tronqué.
export const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const CODE_LENGTH = 6;

/** Code d'accès d'un prospect. `randomInt` et pas `Math.random` : pas de suite prévisible. */
export function generateProspectCode(): string {
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i++) out += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  return out;
}

/** Code saisi/collé → code canonique, ou null s'il ne peut pas en être un. */
export function normalizeProspectCode(raw: string): string | null {
  const cleaned = (raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length !== CODE_LENGTH) return null;
  for (const ch of cleaned) if (!CODE_ALPHABET.includes(ch)) return null;
  return cleaned;
}
