import '../../../__mocks__/redis';
import { redisMock, redisSubscriberMock } from '../../../__mocks__/redis';
import { startBus, _setBusEnabled, _resetBus } from '../../../redis/bus';
import { SSEService } from '../sse.service';
import type { Response } from 'express';

// Un joueur connecté au worker A doit voir ce qui se passe sur le worker B : c'est toute la
// raison d'être du bus côté SSE. Les six canaux sont testés, parce qu'en oublier un
// donnerait une fonctionnalité temps réel qui marche « sauf pour les messages privés ».
function fakeRes() {
  const listeners: Record<string, () => void> = {};
  const res = {
    setHeader: jest.fn(), flushHeaders: jest.fn(), write: jest.fn(),
    on: jest.fn((ev: string, cb: () => void) => { listeners[ev] = cb; }),
  } as unknown as Response;
  return { res, close: () => listeners['close']?.() };
}

const sse = () => SSEService.getInstance();
const recevoir = (payload: unknown) => {
  const handler = redisSubscriberMock.on.mock.calls.find((c) => c[0] === 'message')![1];
  handler('palova:sse', JSON.stringify({ from: 'autre-instance', payload }));
};
const dernierWrite = (res: Response) => {
  const calls = (res.write as jest.Mock).mock.calls;
  return calls.length ? String(calls[calls.length - 1][0]) : '';
};

// Les 6 canaux : comment on s'abonne, comment on émet, ce que le bus doit transporter.
const CANAUX = [
  { kind: 'resource', abonner: (r: Response) => sse().addClient('r1', r), emettre: (e: never) => sse().broadcast('r1', e), id: 'r1' },
  { kind: 'user', abonner: (r: Response) => sse().addUserClient('u1', r), emettre: (e: never) => sse().notifyUser('u1', e), id: 'u1' },
  { kind: 'match', abonner: (r: Response) => sse().addMatchClient('m1', 'u1', r), emettre: (e: never) => sse().broadcastMatch('m1', e), id: 'm1' },
  { kind: 'conversation', abonner: (r: Response) => sse().addConversationClient('cv1', 'u1', r), emettre: (e: never) => sse().broadcastConversation('cv1', e), id: 'cv1' },
  { kind: 'groupChat', abonner: (r: Response) => sse().addGroupChatClient('g1', 'u1', r), emettre: (e: never) => sse().broadcastGroupChat('g1', e), id: 'g1' },
  { kind: 'club', abonner: (r: Response) => sse().addClubClient('cl1', r), emettre: (e: never) => sse().broadcastClub('cl1', e), id: 'cl1' },
] as const;

describe('SSEService — bus entre instances', () => {
  beforeEach(() => { jest.useFakeTimers(); _resetBus(); _setBusEnabled(true); });
  afterEach(() => { jest.useRealTimers(); _setBusEnabled(false); });

  for (const canal of CANAUX) {
    it(`canal ${canal.kind} : diffuse localement ET annonce aux autres instances`, () => {
      const { res, close } = fakeRes();
      canal.abonner(res);
      redisMock.publish.mockClear();

      canal.emettre({ type: 'test' } as never);

      expect(dernierWrite(res)).toContain('"type":"test"');
      expect(redisMock.publish).toHaveBeenCalledTimes(1);
      const [c, brut] = redisMock.publish.mock.calls[0];
      expect(c).toBe('palova:sse');
      expect(JSON.parse(brut as string).payload).toEqual({ kind: canal.kind, id: canal.id, event: { type: 'test' } });
      close();
    });

    it(`canal ${canal.kind} : rejoue localement ce qu'une AUTRE instance a émis, sans republier`, async () => {
      const { res, close } = fakeRes();
      canal.abonner(res);
      await startBus();
      redisMock.publish.mockClear();

      recevoir({ kind: canal.kind, id: canal.id, event: { type: 'venu-d-ailleurs' } });

      expect(dernierWrite(res)).toContain('"type":"venu-d-ailleurs"');
      expect(redisMock.publish).not.toHaveBeenCalled(); // sinon : ping-pong entre instances
      close();
    });
  }

  it('un événement destiné à un autre identifiant ne réveille personne', async () => {
    const { res, close } = fakeRes();
    sse().addClubClient('cl1', res);
    await startBus();
    const avant = (res.write as jest.Mock).mock.calls.length;

    recevoir({ kind: 'club', id: 'un-autre-club', event: { type: 'ignore' } });

    expect((res.write as jest.Mock).mock.calls.length).toBe(avant);
    close();
  });
});
