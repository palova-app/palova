import { redis } from '../../redis/client';
import { reportError } from '../../observability/reportError';

/**
 * Tenue de place d'un créneau — premier des deux niveaux du « zéro double-réservation »
 * (le second, absolu, est la transaction Serializable de la confirmation).
 *
 * ⚠️ Le verrou porte sur l'INTERVALLE, pas sur l'heure de début. Tant que la grille avançait
 * d'une durée pleine, deux créneaux distincts ne se recouvraient jamais et une clé par heure
 * de début suffisait. Depuis que le pas peut être plus court que la durée (`effectiveSlotStep`),
 * 9h00-10h30 et 9h30-11h00 sont deux créneaux DIFFÉRENTS qui se chevauchent : avec une clé par
 * début, deux joueurs entraient tous les deux en paiement et le second ne l'apprenait qu'à la
 * confirmation — après avoir payé.
 *
 * L'intervalle est découpé en cases de 15 min (le pas le plus fin que `validateSlotStep`
 * autorise). Deux intervalles qui se chevauchent partagent forcément au moins une case : leur
 * intersection n'est pas vide, et la case qui contient son premier instant est touchée par les
 * deux. Aucun alignement n'est supposé — un club peut ouvrir à 08:07.
 */

/** Largeur d'une case de verrou, en minutes. Doit rester ≤ au pas le plus fin autorisé. */
export const HOLD_LOCK_BUCKET_MIN = 15;

const BUCKET_MS = HOLD_LOCK_BUCKET_MIN * 60_000;

/**
 * Clés couvrant `[startTime, endTime)`.
 *
 * ⚠️ `{resourceId}` est un hash tag Redis : il garde toutes les clés d'un terrain sur le même
 * slot, sans quoi la pose atomique serait refusée le jour où Redis passe en cluster.
 */
export function holdLockKeys(resourceId: string, startTime: Date, endTime: Date): string[] {
  const from = Math.floor(startTime.getTime() / BUCKET_MS);
  // Case de fin EXCLUSIVE : un créneau qui finit pile à 10h00 ne tient pas la case de 10h00.
  const to = Math.ceil(endTime.getTime() / BUCKET_MS) - 1;
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return [];

  const keys: string[] = [];
  for (let b = from; b <= to; b++) keys.push(`lock:resource:{${resourceId}}:${b}`);
  return keys;
}

/**
 * Pose les clés d'un intervalle, tout ou rien.
 *
 * ⚠️ Le script Lua est indispensable : posées une à une, deux tenues concurrentes qui se
 * chevauchent peuvent se bloquer MUTUELLEMENT (chacune prend une case que l'autre attend) et
 * échouer toutes les deux, alors qu'une seule devait échouer. Redis exécute un script d'un
 * seul tenant, donc l'examen et la pose ne peuvent pas s'entrelacer.
 */
const ACQUIRE_SCRIPT = `
for i = 1, #KEYS do
  if redis.call('EXISTS', KEYS[i]) == 1 then return 0 end
end
for i = 1, #KEYS do
  redis.call('SET', KEYS[i], ARGV[1], 'EX', ARGV[2])
end
return 1
`;

export async function acquireHoldLock(
  resourceId: string, startTime: Date, endTime: Date, holderId: string, ttlSeconds: number,
): Promise<boolean> {
  const keys = holdLockKeys(resourceId, startTime, endTime);
  // ⚠️ Intervalle vide ou inversé : rien à tenir, donc rien ne s'y oppose — on rend `true`.
  // Rendre `false` ferait dire « créneau déjà tenu » à une demande simplement MALFORMÉE, alors
  // que c'est `slotGridError` (juste après) qui doit la refuser en VALIDATION_ERROR. Aucun
  // risque : une durée nulle ou négative ne franchit jamais cette validation.
  if (keys.length === 0) return true;
  try {
    const acquired = await redis.eval(ACQUIRE_SCRIPT, keys.length, ...keys, holderId, String(ttlSeconds));
    return acquired === 1;
  } catch (err) {
    // ⚠️ On reste FAIL-CLOSED, délibérément : sans verrou, deux joueurs entrent en paiement sur
    // le même créneau et le second est refusé par la transaction Serializable — mais APRÈS
    // capture de son PaymentIntent, que `confirmReservation` ne rembourse pas. Mieux vaut
    // refuser de vendre que d'encaisser sans rendre le terrain. C'est la seule dépendance
    // fail-closed du parcours ; tout le reste (rate-limit, cronLock, bus, invalidation de
    // cache) est fail-open par choix, parce qu'aucun ne touche à l'argent.
    // Ce qui change ici, c'est qu'on le DIT : un code dédié plutôt qu'une 500 muette, et une
    // trace pour que la panne se voie.
    reportError(err, { source: 'acquireHoldLock', resourceId });
    throw new Error('BOOKING_LOCK_UNAVAILABLE');
  }
}

/**
 * Relâche les clés d'un intervalle. Best-effort : une clé déjà expirée n'est pas une erreur,
 * et une panne Redis non plus.
 *
 * ⚠️ Ce relâchement est appelé APRÈS le commit de `confirmReservation` et de `performCancel`.
 * Laisser l'erreur remonter faisait échouer une opération DÉJÀ acquise : le joueur voyait un
 * échec alors qu'il venait d'être débité et que sa réservation était confirmée en base. Le
 * verrou, lui, expire seul au bout de son TTL — il n'y a rien à réparer en urgence.
 */
export async function releaseHoldLock(resourceId: string, startTime: Date, endTime: Date): Promise<void> {
  const keys = holdLockKeys(resourceId, startTime, endTime);
  if (keys.length === 0) return;
  try {
    await redis.del(...keys);
  } catch (err) {
    reportError(err, { source: 'releaseHoldLock', resourceId });
  }
}
