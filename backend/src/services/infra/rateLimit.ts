import { redis } from '../../redis/client';

/**
 * Clés (IP ou userId) exemptées de TOUT rate limit, séparées par des virgules.
 *
 * Unique usage prévu : les tirs de charge (`loadtest/`). Le backstop par IP de
 * `/availability` (240 req/min) plafonne une IP unique à 4 req/s — impossible d'y
 * simuler une ruée depuis une machine de tir sans exempter son adresse. Exempter une
 * IP connue le temps du tir laisse la limite active pour tout le reste du monde.
 *
 * ⚠️ À retirer de `.env.prod` dès le tir terminé : une IP listée ici peut marteler les
 * routes publiques sans aucun frein. Lue à CHAQUE appel (négligeable devant l'aller-retour
 * Redis qu'elle évite) pour qu'une bascule ne demande qu'un redémarrage du conteneur.
 */
function isBypassed(key: string): boolean {
  const raw = process.env.RATE_LIMIT_BYPASS;
  if (!raw || !key) return false;
  return raw.split(',').some((entry) => entry.trim() === key);
}

/**
 * Fenêtre fixe (pas de sliding window) : clé `rl:{bucket}:{userId}:{floor(now/windowSec)}`.
 * Fail-open sur toute erreur Redis (down, timeout) — le chat ne meurt jamais si Redis est
 * indisponible ; seul le dépassement RÉEL de la limite lève.
 */
export async function assertRateLimit(bucket: string, userId: string, max: number, windowSec: number): Promise<void> {
  if (isBypassed(userId)) return;

  const windowStart = Math.floor(Date.now() / 1000 / windowSec);
  const key = `rl:${bucket}:${userId}:${windowStart}`;
  let count: number;
  try {
    count = await redis.incr(key);
    if (count === 1) await redis.expire(key, windowSec);
  } catch (err) {
    console.error('[rateLimit] Redis indisponible, fail-open', err);
    return;
  }
  if (count > max) throw new Error('RATE_LIMITED');
}
