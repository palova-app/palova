import '../../../__mocks__/redis';
import { redisMock } from '../../../__mocks__/redis';
import { holdLockKeys, acquireHoldLock, releaseHoldLock, HOLD_LOCK_BUCKET_MIN } from '../holdLock';

const at = (iso: string) => new Date(iso);

describe('holdLockKeys — le verrou couvre l’intervalle', () => {
  it('découpe la durée en cases du pas le plus fin', () => {
    // 1h30 = 6 cases de 15 min.
    expect(holdLockKeys('c1', at('2026-08-10T08:00:00Z'), at('2026-08-10T09:30:00Z'))).toHaveLength(90 / HOLD_LOCK_BUCKET_MIN);
  });

  it('n’occupe PAS la case où le créneau se termine', () => {
    const a = holdLockKeys('c1', at('2026-08-10T08:00:00Z'), at('2026-08-10T09:00:00Z'));
    const b = holdLockKeys('c1', at('2026-08-10T09:00:00Z'), at('2026-08-10T10:00:00Z'));
    // 8h-9h et 9h-10h s'enchaînent sans se toucher : deux joueurs peuvent les tenir ensemble.
    expect(a.filter((k) => b.includes(k))).toEqual([]);
  });

  // ⚠️ La raison d'être du module : sans cela, deux joueurs entraient tous les deux en
  // paiement sur des créneaux qui se recouvrent, et le second ne l'apprenait qu'à la
  // confirmation — après avoir payé.
  it('deux créneaux qui se chevauchent partagent au moins une case', () => {
    const a = holdLockKeys('c1', at('2026-08-10T09:00:00Z'), at('2026-08-10T10:30:00Z'));
    const b = holdLockKeys('c1', at('2026-08-10T09:30:00Z'), at('2026-08-10T11:00:00Z'));
    expect(a.filter((k) => b.includes(k)).length).toBeGreaterThan(0);
  });

  it('ne suppose AUCUN alignement des horaires du club (ouverture à 08:07)', () => {
    const a = holdLockKeys('c1', at('2026-08-10T08:07:00Z'), at('2026-08-10T09:37:00Z'));
    const b = holdLockKeys('c1', at('2026-08-10T09:22:00Z'), at('2026-08-10T10:52:00Z'));
    expect(a.filter((k) => b.includes(k)).length).toBeGreaterThan(0);
  });

  it('sépare deux terrains, même à la même heure', () => {
    const a = holdLockKeys('c1', at('2026-08-10T09:00:00Z'), at('2026-08-10T10:30:00Z'));
    const b = holdLockKeys('c2', at('2026-08-10T09:00:00Z'), at('2026-08-10T10:30:00Z'));
    expect(a.filter((k) => b.includes(k))).toEqual([]);
  });

  it('garde les clés d’un terrain sur un même slot Redis (hash tag)', () => {
    for (const k of holdLockKeys('c1', at('2026-08-10T09:00:00Z'), at('2026-08-10T10:30:00Z'))) {
      expect(k).toContain('{c1}');
    }
  });

  it('rend une liste vide pour un intervalle nul ou inversé', () => {
    expect(holdLockKeys('c1', at('2026-08-10T09:00:00Z'), at('2026-08-10T09:00:00Z'))).toEqual([]);
    expect(holdLockKeys('c1', at('2026-08-10T10:00:00Z'), at('2026-08-10T09:00:00Z'))).toEqual([]);
    expect(holdLockKeys('c1', new Date('pas une date'), at('2026-08-10T09:00:00Z'))).toEqual([]);
  });
});

describe('acquireHoldLock / releaseHoldLock', () => {
  it('pose toutes les cases d’un seul script, avec le TTL', async () => {
    redisMock.eval.mockResolvedValue(1);

    const ok = await acquireHoldLock('c1', at('2026-08-10T09:00:00Z'), at('2026-08-10T10:30:00Z'), 'u1', 300);

    expect(ok).toBe(true);
    const [script, count, ...rest] = redisMock.eval.mock.calls[0];
    expect(script).toContain("redis.call('SET'");
    expect(count).toBe(6);
    expect(rest.slice(count)).toEqual(['u1', '300']);
  });

  it('rend false quand une case est déjà tenue', async () => {
    redisMock.eval.mockResolvedValue(0);
    await expect(acquireHoldLock('c1', at('2026-08-10T09:00:00Z'), at('2026-08-10T10:30:00Z'), 'u1', 300)).resolves.toBe(false);
  });

  // ⚠️ Un intervalle malformé ne doit PAS se déguiser en « créneau déjà tenu » : c'est
  // `slotGridError` qui doit le refuser, avec le bon message.
  it('ne touche pas Redis pour un intervalle vide, et ne bloque pas', async () => {
    await expect(acquireHoldLock('c1', at('2026-08-10T09:00:00Z'), at('2026-08-10T09:00:00Z'), 'u1', 300)).resolves.toBe(true);
    expect(redisMock.eval).not.toHaveBeenCalled();
  });

  it('relâche toutes les cases en un seul appel', async () => {
    await releaseHoldLock('c1', at('2026-08-10T09:00:00Z'), at('2026-08-10T10:30:00Z'));
    expect(redisMock.del).toHaveBeenCalledTimes(1);
    expect(redisMock.del.mock.calls[0]).toHaveLength(6);
  });

  it('ne fait rien à relâcher quand rien n’a pu être posé', async () => {
    await releaseHoldLock('c1', at('2026-08-10T09:00:00Z'), at('2026-08-10T09:00:00Z'));
    expect(redisMock.del).not.toHaveBeenCalled();
  });

  // ⚠️ Redis muet est la SEULE dépendance fail-closed du parcours de réservation (le reste du
  // système est fail-open par choix : rate-limit, cronLock, bus, invalidation de cache). On la
  // garde fermée — sans verrou, deux joueurs paient le même créneau et le second est refusé
  // APRÈS capture de son PaymentIntent. Mais elle doit échouer en le DISANT.
  describe('Redis injoignable', () => {
    const panne = () => new Error('Stream isn\'t writeable and enableOfflineQueue options is false');

    it('la pose du verrou refuse par un code dédié, jamais une erreur brute', async () => {
      redisMock.eval.mockRejectedValue(panne());
      await expect(acquireHoldLock('c1', at('2026-08-10T09:00:00Z'), at('2026-08-10T10:30:00Z'), 'u1', 300))
        .rejects.toThrow('BOOKING_LOCK_UNAVAILABLE');
    });

    // ⚠️ Le vrai piège, et il touche à l'argent : `releaseHoldLock` est appelé APRÈS le commit
    // de `confirmReservation`. S'il lève, le joueur voit un échec alors qu'il a été débité et
    // que sa réservation est confirmée en base. Idem pour l'annulation, qui échouerait après
    // être devenue effective. Ce relâchement est du nettoyage : il ne doit jamais faire tomber
    // une opération déjà acquise.
    it('le relâchement avale la panne : une opération déjà committée ne retombe pas', async () => {
      redisMock.del.mockRejectedValue(panne());
      await expect(releaseHoldLock('c1', at('2026-08-10T09:00:00Z'), at('2026-08-10T10:30:00Z')))
        .resolves.toBeUndefined();
    });
  });
});
