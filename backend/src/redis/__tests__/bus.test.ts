import '../../__mocks__/redis';
import { redisMock, redisSubscriberMock } from '../../__mocks__/redis';
import { INSTANCE_ID, publishBus, onBus, startBus, _setBusEnabled, _resetBus, _clearBusHandlers, BusUnavailable } from '../bus';

// Bus temps réel entre instances du backend. Il n'existe que pour le jour où le backend
// tournera en plusieurs process : chaque instance ne connaît que SES clients SSE et SES
// caches, et doit apprendre des autres ce qui s'est passé chez elles.
beforeEach(() => {
  _resetBus();
  _clearBusHandlers();
  _setBusEnabled(true);
});
afterEach(() => _setBusEnabled(false));

const recevoir = (channel: string, brut: string) => {
  const handler = redisSubscriberMock.on.mock.calls.find((c) => c[0] === 'message')?.[1];
  if (!handler) throw new Error('aucun abonnement au canal');
  handler(channel, brut);
};

describe('publication', () => {
  it('publie la charge utile estampillée de l’instance émettrice', () => {
    publishBus('sse', { kind: 'club', id: 'c1' });

    expect(redisMock.publish).toHaveBeenCalledTimes(1);
    const [canal, brut] = redisMock.publish.mock.calls[0];
    expect(canal).toBe('palova:sse');
    expect(JSON.parse(brut as string)).toEqual({ from: INSTANCE_ID, payload: { kind: 'club', id: 'c1' } });
  });

  it('ne publie rien quand le bus est éteint (mono-instance, tests)', () => {
    _setBusEnabled(false);
    publishBus('sse', { kind: 'club' });
    expect(redisMock.publish).not.toHaveBeenCalled();
  });

  it('un Redis muet ne fait jamais échouer l’appelant', () => {
    redisMock.publish.mockRejectedValue(new Error('Redis down'));
    expect(() => publishBus('sse', { kind: 'club' })).not.toThrow();
  });
});

describe('réception', () => {
  it('remet la charge utile au handler du canal', async () => {
    const vu: unknown[] = [];
    onBus('sse', (p) => vu.push(p));
    await startBus();

    recevoir('palova:sse', JSON.stringify({ from: 'une-autre-instance', payload: { kind: 'club', id: 'c9' } }));

    expect(vu).toEqual([{ kind: 'club', id: 'c9' }]);
  });

  // Redis renvoie à l'émetteur ce qu'il a publié : sans ce filtre, l'instance qui diffuse
  // un événement SSE le rediffuserait une seconde fois à ses propres clients.
  it('ignore ses propres messages', async () => {
    const vu: unknown[] = [];
    onBus('sse', (p) => vu.push(p));
    await startBus();

    recevoir('palova:sse', JSON.stringify({ from: INSTANCE_ID, payload: { kind: 'club' } }));

    expect(vu).toEqual([]);
  });

  it('un message illisible ne casse pas l’abonnement', async () => {
    const vu: unknown[] = [];
    onBus('sse', (p) => vu.push(p));
    await startBus();

    expect(() => recevoir('palova:sse', 'ceci n’est pas du JSON')).not.toThrow();
    recevoir('palova:sse', JSON.stringify({ from: 'ailleurs', payload: 'ok' }));
    expect(vu).toEqual(['ok']);
  });

  it('s’abonne à tous les canaux déclarés, une seule fois', async () => {
    onBus('sse', () => {});
    onBus('cache', () => {});
    await startBus();
    await startBus(); // rejouer le démarrage ne doit pas doubler les abonnements

    expect(redisMock.duplicate).toHaveBeenCalledTimes(1);
    expect(redisSubscriberMock.subscribe).toHaveBeenCalledWith('palova:sse', 'palova:cache');
  });
});

// Attrapé en conditions réelles, pas par les mocks : `duplicate()` hérite de `lazyConnect`,
// et `subscribe` mourait sur « Stream isn't writeable ».
it('connecte le client dupliqué avant de s’abonner', async () => {
  onBus('sse', () => {});
  await startBus();

  expect(redisSubscriberMock.subscribe).toHaveBeenCalled();
});

// Le bus est un confort : une instance doit démarrer même si Redis refuse l'abonnement.
it('signale son indisponibilité sans empêcher le démarrage', async () => {
  redisSubscriberMock.subscribe.mockRejectedValue(new Error('Stream isn\'t writeable'));
  onBus('sse', () => {});

  await expect(startBus()).rejects.toBeInstanceOf(BusUnavailable);

  // et l'abonnement reste retentable au prochain démarrage
  redisSubscriberMock.subscribe.mockResolvedValue(1);
  await expect(startBus()).resolves.toBeUndefined();
});
