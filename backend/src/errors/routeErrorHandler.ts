import { NextFunction, Response } from 'express';
import { statusFor } from './registry';

/**
 * Le `handleError` de chaque routeur, écrit une fois. Code connu (table du routeur, puis
 * registre global) → `{ error: CODE }` avec son statut, et `subject` quand l'erreur en porte un
 * (les tournois précisent ainsi QUEL joueur pose problème). Sinon → `next(err)`, donc 500 et
 * GlitchTip via `observability/errorHandler.ts`.
 */
export function routeErrorHandler(local?: Record<string, number>) {
  return (err: unknown, res: Response, next: NextFunction): void => {
    const message = (err as Error)?.message;
    const status = typeof message === 'string' ? statusFor(message, local) : undefined;
    if (status) {
      const subject = (err as { subject?: string }).subject;
      res.status(status).json({ error: message, ...(subject ? { subject } : {}) });
      return;
    }
    next(err);
  };
}
