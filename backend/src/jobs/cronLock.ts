import { randomUUID } from 'node:crypto';
import cron from 'node-cron';
import { prisma } from '../db/prisma';
import { reportError } from '../observability/reportError';

/**
 * Verrou persistant partage par tous les workers, independant de Redis.
 * Une seule autorite (PostgreSQL) evite les doubles executions pendant une panne
 * Redis, son redemarrage, ou une transition entre deux systemes de verrouillage.
 * Le TTL doit rester inferieur a la periode et superieur a la duree de la tache.
 * La ligne n'est jamais effacee en fin de tache, meme apres un echec partiel :
 * une reprise automatique pourrait rejouer un effet financier deja effectue.
 */
export async function withCronLock(nom: string, ttlSeconds: number, tache: () => unknown | Promise<unknown>): Promise<void> {
  if (!Number.isSafeInteger(ttlSeconds) || ttlSeconds <= 0) throw new Error('INVALID_CRON_LOCK_TTL');
  try {
    const acquired = await prisma.$queryRaw<Array<{ name: string }>>`
      INSERT INTO cron_locks (name, owner, expires_at)
      VALUES (${nom}, ${randomUUID()}, clock_timestamp() + ${ttlSeconds} * interval '1 second')
      ON CONFLICT (name) DO UPDATE
        SET owner = EXCLUDED.owner, expires_at = EXCLUDED.expires_at
        WHERE cron_locks.expires_at <= clock_timestamp()
      RETURNING name
    `;
    if (acquired.length === 0) return;
  } catch (error) {
    // Aucun effet metier si l'exclusivite ne peut pas etre prouvee.
    reportError(error, { source: `cron:${nom}:lock` });
    return;
  }
  try {
    await tache();
  } catch (error) {
    reportError(error, { source: `cron:${nom}` });
  }
}

/** Chaque process planifie, mais un seul acquiert l'occurrence en base. */
export function cronOnce(
  nom: string,
  ttlSeconds: number,
  expression: string,
  tache: () => unknown | Promise<unknown>,
  options?: { timezone?: string },
): void {
  cron.schedule(expression, () => { void withCronLock(nom, ttlSeconds, tache); }, options);
}
