// Client abonné rendu par `duplicate()` : le bus temps réel s'y abonne, et les tests
// rejouent un message venu d'une autre instance en appelant le handler passé à `on('message')`.
export const redisSubscriberMock = {
  status: 'wait', // comme un client `duplicate()` avec lazyConnect : le bus doit le connecter
  subscribe: jest.fn(),
  on: jest.fn(),
  connect: jest.fn(),
  quit: jest.fn(),
};

export const redisMock = {
  set: jest.fn(),
  del: jest.fn(),
  // Pose atomique de la tenue de place (script Lua multi-clés, cf. services/reservation/holdLock.ts).
  eval: jest.fn(),
  get: jest.fn(),
  exists: jest.fn(),
  incr: jest.fn(),
  expire: jest.fn(),
  ping: jest.fn(),
  connect: jest.fn(),
  on: jest.fn(),
  publish: jest.fn(),
  sadd: jest.fn(),
  srem: jest.fn(),
  smembers: jest.fn(),
  duplicate: jest.fn(() => redisSubscriberMock),
};

jest.mock('../redis/client', () => ({
  __esModule: true,
  redis: redisMock,
}));

beforeEach(() => {
  Object.values(redisMock).forEach((fn) => (fn as jest.Mock).mockReset());
  Object.values(redisSubscriberMock).forEach((fn) => { if (typeof fn === 'function') (fn as jest.Mock).mockReset(); });
  redisSubscriberMock.connect.mockResolvedValue(undefined);
  redisSubscriberMock.subscribe.mockResolvedValue(1);
  // `duplicate()` doit continuer à rendre l'abonné après le reset ci-dessus.
  redisMock.duplicate.mockReturnValue(redisSubscriberMock);
  redisMock.publish.mockResolvedValue(1);
  // Tenue de place acquise par défaut : un test qui veut un créneau DÉJÀ tenu pose 0.
  redisMock.eval.mockResolvedValue(1);
  redisMock.sadd.mockResolvedValue(1);
  redisMock.srem.mockResolvedValue(1);
  redisMock.smembers.mockResolvedValue([]);
});
