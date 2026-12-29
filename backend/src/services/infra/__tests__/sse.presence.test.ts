import '../../../__mocks__/redis';
import { redisMock } from '../../../__mocks__/redis';
import { SSEService } from '../sse.service';
import type { Response } from 'express';

// « Cette personne lit-elle déjà le fil ? » sert à NE PAS lui envoyer d'email. La réponse ne
// peut pas venir du seul process : avec deux workers, chacun ne voit que ses propres lecteurs
// et enverrait un email à quelqu'un qui a la conversation ouverte sur l'autre.
function fakeRes() {
  const listeners: Record<string, () => void> = {};
  const res = {
    setHeader: jest.fn(), flushHeaders: jest.fn(), write: jest.fn(),
    on: jest.fn((ev: string, cb: () => void) => { listeners[ev] = cb; }),
  } as unknown as Response;
  return { res, close: () => listeners['close']?.() };
}
const sse = () => SSEService.getInstance();

beforeEach(() => { jest.useFakeTimers(); redisMock.smembers?.mockResolvedValue?.([]); });
afterEach(() => jest.useRealTimers());

describe('présence partagée', () => {
  it('inscrit le lecteur dans le registre partagé à l’ouverture du flux', () => {
    const { res, close } = fakeRes();
    sse().addConversationClient('cv-p1', 'u-lecteur', res);

    expect(redisMock.sadd).toHaveBeenCalledWith('presence:conversation:cv-p1', 'u-lecteur');
    close();
  });

  it('l’en retire quand il ferme l’onglet', () => {
    const { res, close } = fakeRes();
    sse().addConversationClient('cv-p2', 'u-lecteur', res);
    close();

    expect(redisMock.srem).toHaveBeenCalledWith('presence:conversation:cv-p2', 'u-lecteur');
  });

  it('watchingUserIds réunit les lecteurs locaux et ceux des autres instances', async () => {
    const { res, close } = fakeRes();
    sse().addMatchClient('m-p1', 'u-ici', res);
    redisMock.smembers.mockResolvedValue(['u-ailleurs', 'u-ici']);

    const vus = await sse().watchingUserIds('match', 'm-p1');

    expect([...vus].sort()).toEqual(['u-ailleurs', 'u-ici']);
    close();
  });

  it('Redis muet : on retombe sur les lecteurs locaux, jamais sur une liste vide', async () => {
    const { res, close } = fakeRes();
    sse().addGroupChatClient('g-p1', 'u-ici', res);
    redisMock.smembers.mockRejectedValue(new Error('Redis down'));

    const vus = await sse().watchingUserIds('groupChat', 'g-p1');

    expect([...vus]).toEqual(['u-ici']);
    close();
  });
});
