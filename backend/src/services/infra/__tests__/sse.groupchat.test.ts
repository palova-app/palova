import { SSEService } from '../sse.service';

// Faux Response Express minimal pour SSE (capture les writes + le handler 'close').
function fakeRes() {
  const writes: string[] = [];
  let closeHandler: (() => void) | null = null;
  return {
    setHeader() {}, flushHeaders() {},
    write(s: string) { writes.push(s); return true; },
    on(event: string, cb: () => void) { if (event === 'close') closeHandler = cb; },
    writes,
    close() { closeHandler?.(); },
  };
}

describe('SSEService — canal par groupe de chat (tournoi/event)', () => {
  const sse = SSEService.getInstance();

  it('suit les userId connectés et les retire à la fermeture', () => {
    const a = fakeRes();
    const b = fakeRes();
    sse.addGroupChatClient('gc1', 'userA', a as never);
    sse.addGroupChatClient('gc1', 'userB', b as never);

    expect(sse.getGroupChatUserIds('gc1')).toEqual(new Set(['userA', 'userB']));

    a.close();
    expect(sse.getGroupChatUserIds('gc1')).toEqual(new Set(['userB']));

    b.close();
    expect(sse.getGroupChatUserIds('gc1')).toEqual(new Set());
  });

  it('broadcastGroupChat écrit le payload SSE à tous les clients du groupe', () => {
    const a = fakeRes();
    sse.addGroupChatClient('gc2', 'userA', a as never);
    a.writes.length = 0; // ignore le message 'connected'

    sse.broadcastGroupChat('gc2', { type: 'group_chat_message', message: { id: 'm1' } });

    expect(a.writes.join('')).toContain('"type":"group_chat_message"');
    expect(a.writes.join('')).toContain('"id":"m1"');
  });
});
