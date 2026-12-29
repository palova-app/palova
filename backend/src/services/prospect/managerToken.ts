import crypto from 'crypto';

/**
 * Jeton du bouton « Ouvrir votre espace gérant » de la lettre « ouverture prochaine ».
 *
 * Même motif que `prospectToken.ts` (payload base64url + HMAC + comparaison en temps constant),
 * mais domaine SÉPARÉ (`prospect-manager:`) : le jeton de désinscription, qui circule dans les
 * en-têtes `List-Unsubscribe`, ne doit jamais ouvrir une session.
 *
 * ⚠️ Ce jeton n'ouvre QUE le compte gérant de la démonstration de CE prospect : la route vérifie
 * que le club est une démo (`isDemoSlug`) et qu'il est bien celui du prospect. Supprimer la démo
 * (ou la convertir en vrai club) suffit à rendre le lien inerte.
 */
const secret = () => process.env.UNSUBSCRIBE_SECRET || process.env.JWT_SECRET || '';
const sign = (payload: string) =>
  crypto.createHmac('sha256', secret()).update(`prospect-manager:${payload}`).digest('base64url');

export function managerToken(prospectId: string): string {
  const payload = Buffer.from(prospectId, 'utf8').toString('base64url');
  return `${payload}.${sign(payload)}`;
}

/** id du prospect si la signature est valide, null sinon. */
export function verifyManagerToken(token: string): string | null {
  const [payload, sig] = (token || '').split('.');
  if (!payload || !sig || !secret()) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(payload));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { return Buffer.from(payload, 'base64url').toString('utf8'); } catch { return null; }
}
