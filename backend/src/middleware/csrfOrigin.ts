import type { NextFunction, Request, Response } from 'express';
import { rootForHost } from '../utils/rootDomains';
import { cookieNames, readCookie } from '../utils/sessionCookie';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function originHost(req: Request): string | null {
  const raw = req.headers.origin || req.headers.referer;
  if (!raw || raw === 'null') return null;
  try { return new URL(raw).host; } catch { return null; }
}

/**
 * Un cookie part TOUT SEUL, y compris vers une requête fabriquée par un autre site. Une
 * écriture authentifiée par le cookie de session doit donc venir d'une page Palova
 * (`Origin`, à défaut `Referer`, sur une racine connue).
 *
 * Hors champ, par construction : les lectures, les requêtes Bearer (un autre site ne peut
 * pas poser l'en-tête) et toute requête sans cookie de session — webhooks Stripe,
 * désinscription en un clic, connexion. Aucune liste d'exemptions à tenir.
 */
export function csrfOrigin(req: Request, res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method)) return next();
  if (req.headers.authorization?.startsWith('Bearer ')) return next();
  if (!readCookie(req, cookieNames().session)) return next();
  const host = originHost(req);
  if (host && rootForHost(host)) return next();
  res.status(403).json({ error: 'CSRF_ORIGIN' });
}
