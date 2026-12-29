import crypto from 'crypto';

// Même motif que `unsubscribeToken.ts` (payload base64url + HMAC + comparaison en temps
// constant), mais domaine SÉPARÉ : le préfixe `prospect:` interdit qu'un token d'un
// mécanisme serve dans l'autre.
const secret = () => process.env.UNSUBSCRIBE_SECRET || process.env.JWT_SECRET || '';
const sign = (payload: string) =>
  crypto.createHmac('sha256', secret()).update(`prospect:${payload}`).digest('base64url');

export function prospectToken(prospectId: string): string {
  const payload = Buffer.from(prospectId, 'utf8').toString('base64url');
  return `${payload}.${sign(payload)}`;
}

/** id du prospect si la signature est valide, null sinon. */
export function verifyProspectToken(token: string): string | null {
  const [payload, sig] = (token || '').split('.');
  if (!payload || !sig) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(payload));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { return Buffer.from(payload, 'base64url').toString('utf8'); } catch { return null; }
}
