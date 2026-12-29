import { InboxService } from '../inbox.service';

const dm = { listInboxThreads: jest.fn(), countUnread: jest.fn(), markRead: jest.fn() };
const group = { listInboxThreads: jest.fn(), countUnread: jest.fn(), markRead: jest.fn() };
const match = { listInboxThreads: jest.fn(), countUnread: jest.fn(), markRead: jest.fn() };

const thread = (kind: string, id: string, at: string, unread = 0) => ({
  kind, id, club: null, title: id, avatar: null, lastMessage: null,
  lastMessageAt: at, unreadCount: unread, state: 'open', stateLabel: null,
});

describe('inbox.service', () => {
  const svc = new InboxService(dm as never, group as never, match as never);
  beforeEach(() => jest.clearAllMocks());

  it('fusionne les trois familles et trie par récence', async () => {
    dm.listInboxThreads.mockResolvedValue([thread('dm', 'c1', '2026-09-01T10:00:00.000Z')]);
    group.listInboxThreads.mockResolvedValue([thread('group', 't1', '2026-09-03T10:00:00.000Z')]);
    match.listInboxThreads.mockResolvedValue([thread('match', 'r1', '2026-09-02T10:00:00.000Z')]);
    const rows = await svc.list('u1');
    expect(rows.map((r) => r.id)).toEqual(['t1', 'r1', 'c1']);
  });

  it('le total est la somme des trois compteurs', async () => {
    dm.countUnread.mockResolvedValue(2);
    group.countUnread.mockResolvedValue(3);
    match.countUnread.mockResolvedValue(4);
    await expect(svc.unreadTotal('u1')).resolves.toEqual({ count: 9 });
  });

  it('markRead aiguille sur la bonne famille (dm)', async () => {
    await svc.markRead('u1', 'dm', 'c1');
    expect(dm.markRead).toHaveBeenCalledWith('c1', 'u1');
    expect(group.markRead).not.toHaveBeenCalled();
    expect(match.markRead).not.toHaveBeenCalled();
  });

  it('markRead aiguille sur la bonne famille (match)', async () => {
    await svc.markRead('u1', 'match', 'r1');
    expect(match.markRead).toHaveBeenCalledWith('r1', 'u1');
    expect(dm.markRead).not.toHaveBeenCalled();
  });

  it('markRead aiguille sur la bonne famille (group), avec groupKind', async () => {
    await svc.markRead('u1', 'group', 't1', 'tournament');
    expect(group.markRead).toHaveBeenCalledWith('tournament', 't1', 'u1');
    expect(dm.markRead).not.toHaveBeenCalled();
  });

  it('refuse un group sans groupKind valide', async () => {
    await expect(svc.markRead('u1', 'group', 't1')).rejects.toThrow('VALIDATION_ERROR');
    expect(group.markRead).not.toHaveBeenCalled();
  });

  it('refuse un kind inconnu', async () => {
    await expect(svc.markRead('u1', 'nope' as never, 'x')).rejects.toThrow('VALIDATION_ERROR');
  });
});
