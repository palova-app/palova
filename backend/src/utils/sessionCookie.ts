import type { CookieOptions, Request, Response } from 'express';
import { rootForHost, scopedCookieName } from './rootDomains';

/** Durée d'une session, alignée sur l'expiration du JWT (`signToken`, 7 j). */
export const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Noms des cookies de CET environnement (suffixés en préprod, cf. `scopedCookieName`).
 * - `session` : le JWT, `HttpOnly` — le seul secret, que le JavaScript de la page ne voit pas.
 * - `hint` : « une session existe », lisible par la page, ne contient rien.
 * - `restore` : le jeton super-admin réel pendant un emprunt d'identité, `HttpOnly`.
 * - `legacyToken` / `clubId` : cookies écrits par le JavaScript du site ; le serveur ne fait
 *   que les EFFACER (déconnexion).
 */
export function cookieNames() {
  return {
    session: scopedCookieName('pv_session'),
    hint: scopedCookieName('pv_auth'),
    restore: scopedCookieName('pv_restore'),
    legacyToken: scopedCookieName('token'),
    clubId: scopedCookieName('clubId'),
  };
}

/** Valeur d'un cookie de la requête (pas de dépendance cookie-parser pour si peu). */
export function readCookie(req: Request, name: string): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() !== name) continue;
    try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return null; }
  }
  return null;
}

/** Hôte vu par le navigateur : `X-Forwarded-Host` (Caddy, réécriture Next) sinon `Host`. */
export function requestHost(req: Request): string {
  const fwd = req.headers['x-forwarded-host'];
  const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0].trim();
  return first || req.headers.host || '';
}

/**
 * Options communes : posé sur la RACINE du domaine visité (`.palova.fr` ou `.palova.app`),
 * hôte-only sur localhost (Chrome refuse `Domain=.localhost`) et sur un hôte inconnu,
 * `Secure` en HTTPS seulement (`req.secure` s'appuie sur `trust proxy` + `X-Forwarded-Proto`).
 */
function baseOptions(req: Request): CookieOptions {
  const root = rootForHost(requestHost(req));
  return {
    path: '/',
    sameSite: 'lax',
    secure: req.secure,
    ...(root && root !== 'localhost' ? { domain: `.${root}` } : {}),
  };
}

/** Point d'écriture UNIQUE de « cette réponse ouvre une session ». */
export function issueSession(req: Request, res: Response, token: string, maxAgeMs = SESSION_MAX_AGE_MS): void {
  const names = cookieNames();
  const base = baseOptions(req);
  res.cookie(names.session, token, { ...base, httpOnly: true, maxAge: maxAgeMs });
  res.cookie(names.hint, '1', { ...base, httpOnly: false, maxAge: maxAgeMs });
}

/** Déconnexion : tout ce qui porte la session, y compris les cookies écrits par le site. */
export function clearSessionCookies(req: Request, res: Response): void {
  const names = cookieNames();
  const base = baseOptions(req);
  for (const name of [names.session, names.hint, names.restore, names.legacyToken, names.clubId]) {
    res.clearCookie(name, base);
  }
}

export function setRestoreCookie(req: Request, res: Response, token: string, maxAgeMs: number): void {
  res.cookie(cookieNames().restore, token, { ...baseOptions(req), httpOnly: true, maxAge: maxAgeMs });
}

export function clearRestoreCookie(req: Request, res: Response): void {
  res.clearCookie(cookieNames().restore, baseOptions(req));
}
