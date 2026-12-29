import { Prisma } from '@prisma/client';
import { prisma } from './prisma';

/**
 * Un conflit de sérialisation (Postgres 40001 → Prisma P2034) ou un deadlock (40P01)
 * est un échec TRANSITOIRE d'une transaction Serializable : la transaction a été
 * intégralement annulée, la bonne réponse est de la rejouer, pas de renvoyer une erreur.
 *
 * ⚠️ Avec le driver adapter de Prisma 7, le conflit arrive en `DriverAdapterError` SANS `code`
 * ni P2034 : le code Postgres est dans `cause.originalCode`. Jusqu'au 2026-10-14 cette forme
 * n'était pas reconnue — aucune transaction n'était donc rejouée, et le perdant d'une course
 * recevait une erreur 500 au lieu de « créneau plus disponible ». Seul un test sur VRAIE base
 * (`src/__integration__/`) pouvait le voir : les tests unitaires mockaient l'ancienne forme.
 */
const RETRYABLE_PG_CODES = new Set(['40001', '40P01']);

export function isSerializationConflict(e: unknown): boolean {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2034') return true;
  type DriverCause = { originalCode?: unknown; kind?: unknown };
  const err = e as {
    code?: unknown; cause?: DriverCause;
    meta?: { code?: unknown; driverAdapterError?: { cause?: DriverCause } };
  } | null;
  if (RETRYABLE_PG_CODES.has(err?.code as string)) return true;
  if (RETRYABLE_PG_CODES.has(err?.cause?.originalCode as string)) return true;
  if (err?.cause?.kind === 'TransactionWriteConflict') return true;
  if (err?.code !== 'P2010') return false;
  // Requête brute (`$queryRaw … FOR UPDATE`) : Prisma 7 range l'erreur du driver dans
  // `meta.driverAdapterError`, sans `meta.code`. Relevé le 2026-12-28 : deux confirmations
  // simultanées du même hold rendaient une 500 au perdant, faute d'être rejouées.
  return RETRYABLE_PG_CODES.has(err.meta?.code as string)
    || RETRYABLE_PG_CODES.has(err.meta?.driverAdapterError?.cause?.originalCode as string);
}

/**
 * Exécute une transaction Serializable en la rejouant automatiquement sur conflit de
 * sérialisation (jusqu'à `maxAttempts`, backoff léger). Toute autre erreur — métier,
 * validation, indisponibilité — remonte inchangée sans retry.
 *
 * ⚠️ Le callback est ré-exécuté à chaque tentative : il ne doit contenir QUE des
 * opérations DB (via `tx`). Les effets de bord externes (Stripe, email, SSE, Redis)
 * restent HORS de la transaction, dans l'appelant (pattern déjà en place partout).
 */
export async function serializableTx<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: { timeout?: number; maxAttempts?: number },
): Promise<T> {
  const maxAttempts = options?.maxAttempts ?? 4;
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await prisma.$transaction(fn, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        ...(options?.timeout != null ? { timeout: options.timeout } : {}),
      });
    } catch (e) {
      lastErr = e;
      if (!isSerializationConflict(e) || attempt >= maxAttempts) throw e;
      await new Promise((r) => setTimeout(r, attempt * 20)); // 20 / 40 / 60 ms
    }
  }
  throw lastErr; // inatteignable (la boucle retourne ou throw), présent pour le typage
}
