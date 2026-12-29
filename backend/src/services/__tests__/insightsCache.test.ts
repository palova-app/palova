import { insightsCached, _setInsightsCacheTtl, _clearInsightsCache } from '../insights/insightsCache';

describe('insightsCached', () => {
  afterEach(() => { _setInsightsCacheTtl(0); _clearInsightsCache(); });

  it('sert la valeur en cache sans rappeler le calcul', async () => {
    _setInsightsCacheTtl(5000);
    const calcul = jest.fn().mockResolvedValue({ a: 1 });
    await insightsCached('club-1', 'occupancy', calcul);
    const second = await insightsCached('club-1', 'occupancy', calcul);
    expect(calcul).toHaveBeenCalledTimes(1);
    expect(second).toEqual({ a: 1 });
  });

  it('cloisonne par club et par bloc', async () => {
    _setInsightsCacheTtl(5000);
    const calcul = jest.fn().mockResolvedValue({ a: 1 });
    await insightsCached('club-1', 'occupancy', calcul);
    await insightsCached('club-2', 'occupancy', calcul);
    await insightsCached('club-1', 'revenue', calcul);
    expect(calcul).toHaveBeenCalledTimes(3);
  });

  // ⚠️ Single-flight : deux gérants qui ouvrent l'écran en même temps ne doivent pas lancer
  // deux fois la requête de huit semaines.
  it('regroupe les appels concurrents en un seul calcul', async () => {
    _setInsightsCacheTtl(5000);
    const calcul = jest.fn(() => new Promise((r) => setTimeout(() => r({ a: 1 }), 10)));
    const [x, y] = await Promise.all([
      insightsCached('club-1', 'members', calcul),
      insightsCached('club-1', 'members', calcul),
    ]);
    expect(calcul).toHaveBeenCalledTimes(1);
    expect(x).toEqual(y);
  });

  // ⚠️ TTL nul = désactivé, et c'est le défaut sous jest : un cache partagé entre tests
  // fausserait les assertions des suites de routes, qui mockent Prisma requête par requête.
  it('TTL nul recalcule a chaque fois', async () => {
    const calcul = jest.fn().mockResolvedValue({ a: 1 });
    await insightsCached('club-1', 'occupancy', calcul);
    await insightsCached('club-1', 'occupancy', calcul);
    expect(calcul).toHaveBeenCalledTimes(2);
  });

  // ⚠️ Un échec n'est JAMAIS mis en cache : le bloc doit pouvoir se réparer au rechargement,
  // sinon une panne d'une seconde éteint la carte pour cinq minutes.
  it('ne met pas un echec en cache', async () => {
    _setInsightsCacheTtl(5000);
    const calcul = jest.fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue({ a: 1 });
    await expect(insightsCached('club-1', 'occupancy', calcul)).rejects.toThrow('boom');
    await expect(insightsCached('club-1', 'occupancy', calcul)).resolves.toEqual({ a: 1 });
  });

  it('recalcule une fois le TTL passe', async () => {
    _setInsightsCacheTtl(5);
    const calcul = jest.fn().mockResolvedValue({ a: 1 });
    await insightsCached('club-1', 'occupancy', calcul);
    await new Promise((r) => setTimeout(r, 20));
    await insightsCached('club-1', 'occupancy', calcul);
    expect(calcul).toHaveBeenCalledTimes(2);
  });
});
