import { Request, Response, NextFunction } from 'express';
import { reportError } from './reportError';
import { statusFor } from '../errors/registry';

/**
 * Gestionnaire d'erreur Express terminal. Remonte l'exception (avec route/méthode/userId,
 * jamais l'email — RGPD) vers GlitchTip, puis rend le 500 générique habituel. Seules les
 * vraies exceptions passent ici : les erreurs métier 4xx sont traduites en amont par les
 * routes et n'atteignent jamais ce middleware (donc ne polluent pas le quota).
 */
export function errorHandler(err: Error, req: Request, res: Response, _next: NextFunction): void {
  // Filet : un code métier connu du registre qui arrive jusqu'ici (routeur sans table, ou
  // `next(err)` direct) est rendu avec son statut au lieu d'un 500 — et n'est pas remonté.
  const status = typeof err?.message === 'string' ? statusFor(err.message) : undefined;
  if (status) {
    res.status(status).json({ error: err.message });
    return;
  }
  // Corps illisible (JSON cassé, corps trop gros…) : c'est body-parser qui lève, avec un
  // `status` 4xx et un `type` (`entity.parse.failed`, `entity.too.large`…). C'est la faute du
  // CLIENT (souvent un robot) : on répond son 4xx, sans remonter ni compter une erreur serveur.
  // ⚠️ Avant (2026-12), chaque JSON cassé partait en 500 + GlitchTip et remplissait le rapport.
  const parser = err as Error & { status?: unknown; type?: unknown };
  if (typeof parser.type === 'string' && typeof parser.status === 'number'
      && parser.status >= 400 && parser.status < 500) {
    res.status(parser.status).json({ error: parser.status === 413 ? 'Requête trop volumineuse' : 'Requête mal formée' });
    return;
  }
  reportError(err, {
    source: 'express',
    route: req.originalUrl,
    method: req.method,
    userId: (req as { user?: { id?: string } }).user?.id,
  });
  res.status(500).json({ error: 'Erreur interne du serveur' });
}
