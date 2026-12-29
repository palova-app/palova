import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GroupChatSheet } from '@/components/chat/GroupChatSheet';
import { api } from '@/lib/api';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';

// GroupChatSheet monte GroupChatThread pour son corps : le chrome (voile, en-tête, sourdine,
// panneau membres) est ce que cette suite teste ; le corps est couvert par
// GroupChatThread.test.tsx (message list, composer, édition/suppression/signalement, SSE).
let lastES: FakeES | null = null;
class FakeES {
  url: string; onmessage: ((e: { data: string }) => void) | null = null; onerror: (() => void) | null = null;
  constructor(url: string) { this.url = url; lastES = this; }
  close() {}
}
(global as unknown as { EventSource: unknown }).EventSource = FakeES;

jest.mock('@/lib/api', () => ({
  assetUrl: (p: string | null) => p,
  groupChatStreamUrl: (_kind: string, _slug: string, _id: string, _token: string) => 'http://x/stream',
  api: {
    getTournamentGroupChat: jest.fn(),
    getEventGroupChat: jest.fn(),
    postTournamentGroupChatMessage: jest.fn(),
    uploadTournamentGroupChatImage: jest.fn(),
    postEventGroupChatMessage: jest.fn(),
    uploadEventGroupChatImage: jest.fn(),
    reportGroupChatMessage: jest.fn().mockResolvedValue({ id: 'rep-1' }),
    setGroupChatMuted: jest.fn((_k, _s, _o, muted) => Promise.resolve({ muted })),
    editGroupChatMessage: jest.fn(),
    deleteGroupChatMessage: jest.fn(),
    markInboxRead: jest.fn().mockResolvedValue({ ok: true }),
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
  lastES = null;
  (api.markInboxRead as jest.Mock).mockResolvedValue({ ok: true });
});

const view = {
  exists: true as const, id: 'gc1', closed: false, closedByName: null,
  messages: [{ id: 'm1', authorId: 'u2', authorName: 'Léa Girard', authorAvatarUrl: null, body: 'Salut !', imageUrl: null, createdAt: new Date().toISOString(), editedAt: null, deleted: false }],
  members: [
    { userId: 'u1', name: 'Moi', avatarUrl: null, isHost: false },
    { userId: 'u2', name: 'Léa Girard', avatarUrl: null, isHost: false },
    { userId: 'ref1', name: 'Denis Fabre', avatarUrl: null, isHost: true },
  ],
};

const wrap = (ui: React.ReactElement) => render(<ThemeProvider>{ui}</ThemeProvider>);

it('affiche le titre et ferme au clic sur ×', async () => {
  (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(view);
  const onClose = jest.fn();
  wrap(<GroupChatSheet kind="tournament" slug="demo" objectId="t1" token="t" viewerUserId="u1" onClose={onClose} />);
  expect(screen.getByText('Groupe de discussion')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Fermer' }));
  expect(onClose).toHaveBeenCalled();
});

it('signale son ouverture pour fermer le widget DM ancré au même coin', async () => {
  (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(view);
  const spy = jest.fn();
  window.addEventListener('palova:open-match-chat', spy);
  wrap(<GroupChatSheet kind="tournament" slug="demo" objectId="t1" token="t" viewerUserId="u1" onClose={jest.fn()} />);
  expect(spy).toHaveBeenCalledTimes(1);
  window.removeEventListener('palova:open-match-chat', spy);
});

it('rend le corps du fil (GroupChatThread) : les messages du groupe s’affichent', async () => {
  (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(view);
  wrap(<GroupChatSheet kind="tournament" slug="demo" objectId="t1" token="t" viewerUserId="u1" onClose={jest.fn()} />);
  expect(await screen.findByText('Salut !')).toBeInTheDocument();
});

describe('liste des membres', () => {
  it('liste des membres repliée par défaut, une fois le fil chargé', async () => {
    (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(view);
    wrap(<GroupChatSheet kind="tournament" slug="demo" objectId="t1" token="t" viewerUserId="u1" onClose={jest.fn()} />);
    expect(await screen.findByRole('button', { name: /3 participants/i })).toBeInTheDocument();
    expect(screen.queryByText('Denis Fabre')).not.toBeInTheDocument();
  });

  it('déplie la liste au clic et affiche le badge J/A sur le bon membre', async () => {
    (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(view);
    wrap(<GroupChatSheet kind="tournament" slug="demo" objectId="t1" token="t" viewerUserId="u1" onClose={jest.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: /3 participants/i }));
    expect(screen.getByText('Denis Fabre')).toBeInTheDocument();
    expect(screen.getByText('J/A')).toBeInTheDocument();
  });

  it('replie la liste au second clic', async () => {
    (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(view);
    wrap(<GroupChatSheet kind="tournament" slug="demo" objectId="t1" token="t" viewerUserId="u1" onClose={jest.fn()} />);
    const toggle = await screen.findByRole('button', { name: /3 participants/i });
    await userEvent.click(toggle);
    expect(screen.getByText('Denis Fabre')).toBeInTheDocument();
    await userEvent.click(toggle);
    expect(screen.queryByText('Denis Fabre')).not.toBeInTheDocument();
  });

  it('libelle la puce « J/A » sur un tournoi', async () => {
    const hostView = { ...view, members: [{ userId: 'u1', name: 'Léa Girard', avatarUrl: null, isHost: true }] };
    (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(hostView);
    wrap(<GroupChatSheet kind="tournament" slug="demo" objectId="t1" token="t" viewerUserId="u1" onClose={jest.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /participant/i }));
    expect(screen.getByText('J/A')).toBeInTheDocument();
  });

  it('libelle la puce « Organisateur » sur un event', async () => {
    const hostView = { ...view, members: [{ userId: 'u1', name: 'Léa Girard', avatarUrl: null, isHost: true }] };
    (api.getEventGroupChat as jest.Mock).mockResolvedValue(hostView);
    wrap(<GroupChatSheet kind="event" slug="demo" objectId="e1" token="t" viewerUserId="u1" onClose={jest.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /participant/i }));
    expect(screen.getByText('Organisateur')).toBeInTheDocument();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SOURDINE — on est inscrit d'office dans le groupe à la clôture des inscriptions.
// ⚠️ Sourdine, jamais « quitter » : un inscrit doit rester joignable par le J/A.
// ─────────────────────────────────────────────────────────────────────────────

it('met le groupe en sourdine et le dit, sans quitter le groupe', async () => {
  (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(view);
  wrap(<GroupChatSheet kind="tournament" slug="demo" objectId="t1" token="tok" viewerUserId="u1" onClose={() => {}} />);

  fireEvent.click(await screen.findByRole('button', { name: /mettre ce groupe en sourdine/i }));

  await waitFor(() => expect(api.setGroupChatMuted).toHaveBeenCalledWith('tournament', 'demo', 't1', true, 'tok'));
  expect(await screen.findByText(/en sourdine/i)).toBeInTheDocument();
  // Toujours membre : la liste des participants ne bouge pas.
  expect(screen.getByText(/3 participants/i)).toBeInTheDocument();
});

it('rouvre les notifications depuis un groupe déjà en sourdine', async () => {
  (api.getEventGroupChat as jest.Mock).mockResolvedValue({ ...view, muted: true });
  wrap(<GroupChatSheet kind="event" slug="demo" objectId="e1" token="tok" viewerUserId="u1" onClose={() => {}} />);

  expect(await screen.findByText(/en sourdine/i)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /réactiver les notifications/i }));

  await waitFor(() => expect(api.setGroupChatMuted).toHaveBeenCalledWith('event', 'demo', 'e1', false, 'tok'));
  await waitFor(() => expect(screen.queryByText(/en sourdine/i)).not.toBeInTheDocument());
});

it('un échec du réglage se dit et ne change pas l’état affiché', async () => {
  (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(view);
  (api.setGroupChatMuted as jest.Mock).mockRejectedValueOnce(new Error('BOOM'));
  wrap(<GroupChatSheet kind="tournament" slug="demo" objectId="t1" token="tok" viewerUserId="u1" onClose={() => {}} />);

  fireEvent.click(await screen.findByRole('button', { name: /mettre ce groupe en sourdine/i }));

  expect(await screen.findByText(/n’a pas pu être enregistré/i)).toBeInTheDocument();
  expect(screen.queryByText(/^En sourdine/i)).not.toBeInTheDocument();
});
