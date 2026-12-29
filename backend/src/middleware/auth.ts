import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { getAuthIdentity } from './authCache';
import { ImpersonationService } from '../services/platform/impersonation.service';
import { cookieNames, readCookie } from '../utils/sessionCookie';
import { enterDemoView } from './demoView';

const impersonationService = new ImpersonationService();

export interface AuthRequest extends Request {
  user?: { id: string; email: string };
  impersonation?: { sessionId: string };
  /** Visite de la démo en lecture seule (cf. `middleware/demoView.ts`). */
  demoView?: { clubId: string };
}

interface TokenPayload {
  id: string;
  email: string;
  tokenVersion?: number;
  impersonation?: { sessionId: string };
  demoView?: { clubId: string };
}

/** Compte supprimé/mot de passe réinitialisé après l'émission du token → révoqué
 *  (cf. audit pré-MEP §2.2 : l'identité n'était jamais revérifiée en base pendant
 *  les 7 j de validité du JWT). Tokens émis avant l'ajout du champ = version 0.
 *  L'identité passe par authCache (TTL 30 s + invalidation aux écritures révocantes) :
 *  fini le SELECT user systématique sur chaque appel authentifié. */
async function tokenRevoked(payload: TokenPayload): Promise<boolean> {
  const identity = await getAuthIdentity(payload.id);
  if (!identity || identity.deleted) return true;
  // ?? 0 côté payload : tolère les fixtures de test écrites à la main sans tokenVersion.
  return (payload.tokenVersion ?? 0) !== identity.tokenVersion;
}

/**
 * Jeton porté par la requête. Bearer d'ABORD : c'est le chemin des appels serveur à serveur
 * (rendu Next), des scripts et des tests, et il ne dit rien au JavaScript d'une page. Sinon
 * le cookie `pv_session`, `HttpOnly`, que le navigateur joint tout seul (spec 2026-09-30).
 */
export function requestToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7);
  return readCookie(req, cookieNames().session);
}

/**
 * Jeton d'un flux SSE ou d'une image privée. `?token=` reste accepté pendant la transition
 * (le site le met dans l'URL, `EventSource` ne sait pas poser d'en-tête) ; sinon même règle
 * que `requestToken` — le navigateur joint le cookie aux requêtes de même origine.
 */
export function streamToken(req: Request): string {
  if (typeof req.query.token === 'string' && req.query.token) return req.query.token;
  return requestToken(req) ?? '';
}

/**
 * Vérifie le JWT et pose req.user = { id, email }.
 * Le rôle/club n'est PLUS dans le token : il se résout par ClubMember
 * (voir requireClubMember), car un utilisateur peut gérer plusieurs clubs.
 *
 * Un jeton d'emprunt (impersonation superadmin) porte en plus `impersonation.sessionId` :
 * revérifié à chaque requête (session active, ni terminée ni expirée) avant de laisser
 * passer, et journalisé une fois le code de statut connu (cf. spec diagnostic club/
 * impersonation 2026-07-30). `req.user` reste réellement la personne impersonée — tout
 * le reste du code d'autorisation (requireClubMember, permissions par rôle) fonctionne
 * sans y toucher.
 */
export async function authMiddleware(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const token = requestToken(req);
  if (!token) {
    res.status(401).json({ error: 'Token manquant' });
    return;
  }

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET!) as TokenPayload;
    if (await tokenRevoked(payload)) {
      res.status(401).json({ error: 'Token invalide' });
      return;
    }

    if (payload.impersonation?.sessionId) {
      const sessionId = payload.impersonation.sessionId;
      const session = await impersonationService.isActive(sessionId, new Date());
      if (!session) {
        res.status(401).json({ error: 'IMPERSONATION_ENDED' });
        return;
      }
      req.impersonation = { sessionId };
      const bodySnapshot = req.body;
      res.on('finish', () => {
        impersonationService.logAction(sessionId, {
          method: req.method, path: req.originalUrl, statusCode: res.statusCode, body: bodySnapshot,
        }).catch((err) => console.error('[impersonation] journalisation échouée', (err as Error).message));
      });
    }

    if (payload.demoView) {
      if (!(await enterDemoView(req, res, payload.demoView.clubId))) return;
      req.demoView = payload.demoView;
    }

    req.user = { id: payload.id, email: payload.email };
    next();
  } catch {
    res.status(401).json({ error: 'Token invalide' });
  }
}

/**
 * Vérifie un token passé en QUERY — `EventSource` et `<img>` ne peuvent pas poser d'en-tête
 * `Authorization`. Contrôle la signature, l'expiration ET la RÉVOCATION, exactement comme
 * `authMiddleware`.
 *
 * Les routes concernées faisaient un `jwt.verify` brut : un jeton révoqué (mot de passe
 * changé, compte supprimé) y restait donc accepté jusqu'à ses 7 jours d'expiration, alors
 * que tout le reste de l'API le refusait — le flux de notifications d'une victime restait
 * ouvert à un jeton volé malgré le geste de remédiation.
 *
 * Renvoie l'id de l'utilisateur, ou `null` si le jeton est absent, invalide ou révoqué.
 */
export async function verifyStreamToken(token: string): Promise<string | null> {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET!) as TokenPayload;
    if (await tokenRevoked(payload)) return null;
    // Un flux et une image échappent au masquage de la visite de démo : ils ne sortent pas.
    if (payload.demoView) return null;
    return payload.id;
  } catch {
    return null;
  }
}

/**
 * Authentification facultative : pose req.user si un Bearer valide est présent,
 * sinon laisse passer en anonyme (jamais de 401). Pour les lectures publiques.
 *
 * Hors périmètre de la revalidation de session d'impersonation ci-dessus (décision
 * assumée, cf. spec) : les scénarios de diagnostic réels passent par des routes
 * authentifiées classiques, pas les lectures publiques.
 */
export async function optionalAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const token = requestToken(req);
  if (token) {
    try {
      const payload = jwt.verify(token, process.env.JWT_SECRET!) as TokenPayload;
      if (!(await tokenRevoked(payload))) {
        if (payload.demoView) {
          if (!(await enterDemoView(req, res, payload.demoView.clubId))) return;
          req.demoView = payload.demoView;
        }
        req.user = { id: payload.id, email: payload.email };
      }
    } catch { /* token invalide → on continue en anonyme */ }
  }
  next();
}
