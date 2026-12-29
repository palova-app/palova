/**
 * Micro-cache process des agrégats du tableau de bord — modelé sur `availabilityCache.ts`
 * (TTL court + single-flight), mais avec une différence de nature qu'il faut avoir en tête.
 *
 * ⚠️ **Aucun invariant d'invalidation, et c'est délibéré.** Le cache de disponibilité est un
 * cache de CORRECTION : une écriture qui change une disponibilité DOIT l'invalider. Celui-ci
 * est un cache de CONFORT — une occupation vieille de cinq minutes ne fait de mal à personne,
 * et un troisième `invalidateX` à tenir dans tout le code se paierait cher pour un gain nul.
 * Ne pas en ajouter un.
 *
 * ⚠️ **Désactivé sous jest** (TTL 0) : les suites de routes mockent Prisma requête par
 * requête, un cache partagé entre tests fausserait leurs assertions. Les tests du cache le
 * rallument via `_setInsightsCacheTtl`.
 */

const MAX_ENTRIES = 500;

let ttlMs = process.env.NODE_ENV === 'test' ? 0 : 5 * 60_000;

/** Réservé aux tests. */
export function _setInsightsCacheTtl(ms: number): void { ttlMs = ms; }
/** Réservé aux tests. */
export function _clearInsightsCache(): void { cache.clear(); enVol.clear(); }

interface Entry { expiresAt: number; value: unknown }

const cache = new Map<string, Entry>();
const enVol = new Map<string, Promise<unknown>>();

export type InsightsBlock = 'occupancy' | 'members' | 'revenue';

function sweepExpired(now: number): void {
  for (const [key, entry] of cache) {
    if (entry.expiresAt <= now) cache.delete(key);
  }
}

export async function insightsCached<T>(
  clubId: string,
  block: InsightsBlock,
  compute: () => Promise<T>,
): Promise<T> {
  if (ttlMs <= 0) return compute();
  const key = `${clubId}:${block}`;
  const now = Date.now();

  const hit = cache.get(key);
  if (hit && hit.expiresAt > now) return hit.value as T;

  const dejaEnVol = enVol.get(key);
  if (dejaEnVol) return dejaEnVol as Promise<T>;

  const p = compute()
    // ⚠️ Seul le SUCCÈS est mis en cache : un échec doit pouvoir se réparer au rechargement,
    // sinon une panne d'une seconde éteint le bloc pour toute la durée du TTL.
    .then((value) => {
      if (cache.size >= MAX_ENTRIES) sweepExpired(Date.now());
      cache.set(key, { expiresAt: Date.now() + ttlMs, value });
      return value;
    })
    .finally(() => { enVol.delete(key); });

  enVol.set(key, p);
  return p;
}
