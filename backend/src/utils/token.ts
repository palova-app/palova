import 'dotenv/config';
import jwt from 'jsonwebtoken';

/** Signe un JWT de session (7 j). `tokenVersion` est comparé à la base par `authMiddleware` :
 *  l'incrémenter révoque tous les jetons déjà émis pour ce compte.
 *
 *  Extrait de `routes/auth.ts` pour être partagé avec `routes/me.ts`, qui doit rendre un
 *  jeton frais quand un changement de mot de passe révoque les sessions existantes. */
export function signToken(user: { id: string; email: string; tokenVersion: number }): string {
  return jwt.sign(
    { id: user.id, email: user.email, tokenVersion: user.tokenVersion },
    process.env.JWT_SECRET!,
    { expiresIn: '7d' },
  );
}

/** Durée d'une visite de l'espace gérant de la démo. */
export const DEMO_VIEW_TTL_MS = 12 * 60 * 60 * 1000;

/** Signe un jeton de VISITE de la démo : le compte gérant fictif, en lecture seule. Le claim
 *  `demoView` est lu par `middleware/auth.ts`, qui refuse alors toute écriture. */
export function signDemoViewToken(user: { id: string; email: string; tokenVersion: number }, clubId: string): string {
  return jwt.sign(
    { id: user.id, email: user.email, tokenVersion: user.tokenVersion, demoView: { clubId } },
    process.env.JWT_SECRET!,
    { expiresIn: DEMO_VIEW_TTL_MS / 1000 },
  );
}

/** Signe un jeton d'emprunt (30 min) pour une session d'impersonation superadmin.
 *  Le claim `impersonation` est invisible pour tout le reste du code — seul
 *  `authMiddleware` le lit, pour revalider la session et journaliser. */
export function signImpersonationToken(
  user: { id: string; email: string; tokenVersion: number },
  session: { id: string; targetName: string; clubSlug: string },
): string {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      tokenVersion: user.tokenVersion,
      impersonation: { sessionId: session.id, targetName: session.targetName, clubSlug: session.clubSlug },
    },
    process.env.JWT_SECRET!,
    { expiresIn: '30m' },
  );
}
