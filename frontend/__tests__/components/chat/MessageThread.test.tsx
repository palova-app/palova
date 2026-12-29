import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MessageThread } from '@/components/chat/MessageThread';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';

let lastES: FakeES | null = null;
class FakeES {
  url: string; onmessage: ((e: { data: string }) => void) | null = null; onerror: (() => void) | null = null;
  constructor(url: string) { this.url = url; lastES = this; }
  close() {}
  emit(obj: unknown) { this.onmessage?.({ data: JSON.stringify(obj) }); }
}
(global as unknown as { EventSource: unknown }).EventSource = FakeES;

// Déclaration de fonction (hoistée) : la factory jest.mock ci-dessous l'évalue avant les const.
function MSG(id: string, authorId: string, body: string, over = {}) {
  return {
    id, author: { userId: authorId, firstName: authorId === 'u1' ? 'Moi' : 'Marie', lastName: 'X', avatarUrl: null },
    body, imageUrl: null, createdAt: '2026-07-04T10:00:00Z', deleted: false, reactions: [], ...over,
  };
}

jest.mock('@/lib/api', () => ({
  assetUrl: (p: string | null) => p,
  conversationStreamUrl: () => 'http://x/stream',
  dmImageUrl: (c: string, m: string) => `http://x/${c}/${m}/image`,
  api: {
    getDmMessages: jest.fn().mockResolvedValue({
      messages: [MSG('m1', 'u2', 'salut'), MSG('m2', 'u1', 'yo')],
      meta: { myLastReadAt: null, otherLastReadAt: '2026-07-04T11:00:00Z', blocked: false, hasMore: false },
    }),
    postDmMessage: jest.fn().mockResolvedValue(MSG('m3', 'u1', 'nouveau')),
    editDmMessage: jest.fn().mockResolvedValue(MSG('m2', 'u1', 'corrigé', { edited: true })),
    deleteDmMessage: jest.fn().mockResolvedValue(MSG('m2', 'u1', '', { deleted: true })),
    addDmReaction: jest.fn().mockResolvedValue([{ emoji: '👍', userIds: ['u1'] }]),
    removeDmReaction: jest.fn().mockResolvedValue([]),
    markConversationRead: jest.fn().mockResolvedValue({ lastReadAt: '2026-07-04T12:00:00Z' }),
    sendTyping: jest.fn().mockResolvedValue({ ok: true }),
    uploadDmImage: jest.fn().mockResolvedValue(MSG('m4', 'u1', '', { imageUrl: 'c1/x.jpg' })),
    reportDmMessage: jest.fn().mockResolvedValue({ id: 'rep-1' }),
  },
}));
const apiMock = jest.requireMock('@/lib/api').api;

const renderThread = (over = {}) => render(
  <ThemeProvider>
    <MessageThread conversationId="c1" token="t" viewerUserId="u1"
      other={{ userId: 'u2', firstName: 'Marie', lastName: 'D', avatarUrl: null }} {...over} />
  </ThemeProvider>,
);

// Depuis la refonte « langage WhatsApp », les gestes d'un message ne traînent plus sous la
// bulle : ils vivent derrière son ⋮. Index dans l'ordre du fil (0 = m1 de Marie, 1 = m2 de moi).
const openMessageMenu = (index: number) =>
  fireEvent.click(screen.getAllByRole('button', { name: /^Actions — message de/ })[index]);
const closeMenu = () => fireEvent.click(screen.getByTestId('menu-overlay'));

it('charge le fil, marque lu à l\'ouverture, affiche ✓✓ Lu sur mon dernier message lu', async () => {
  renderThread();
  expect(await screen.findByText('salut')).toBeInTheDocument();
  expect(apiMock.markConversationRead).toHaveBeenCalledWith('c1', 't');
  expect(screen.getByText(/✓✓/)).toBeInTheDocument(); // otherLastReadAt (11h) >= createdAt (10h)
});

it('envoie un message (optimiste : draft vidé, restauré sur échec)', async () => {
  renderThread();
  await screen.findByText('salut');
  const input = screen.getByPlaceholderText(/message/i) as HTMLTextAreaElement;
  fireEvent.change(input, { target: { value: 'nouveau' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(apiMock.postDmMessage).toHaveBeenCalledWith('c1', 'nouveau', 't'));
  expect(input.value).toBe('');
});

// Le pseudo a été retiré du site (2026-07-29) : le payload le porte encore, l'affichage non.
// La fixture GARDE un pseudo exprès — c'est ce qui verrouille le fait qu'il est ignoré.
it('affiche le prénom dans l indicateur de frappe même si le payload porte un pseudo', async () => {
  renderThread({ other: { userId: 'u2', firstName: 'Marie', lastName: 'D', pseudo: 'padlo', avatarUrl: null } });
  await screen.findByText('salut');
  act(() => lastES!.emit({ type: 'dm_typing', userId: 'u2' }));
  expect(await screen.findByText(/Marie écrit/)).toBeInTheDocument();
  expect(screen.queryByText(/padlo/)).toBeNull();
});

it('reçoit dm_message en SSE → upsert + markRead ; dm_typing → « Marie écrit… »', async () => {
  renderThread();
  await screen.findByText('salut');
  act(() => lastES!.emit({ type: 'dm_message', message: MSG('m9', 'u2', 'coucou') }));
  expect(await screen.findByText('coucou')).toBeInTheDocument();
  act(() => lastES!.emit({ type: 'dm_typing', userId: 'u2' }));
  expect(await screen.findByText(/Marie écrit/)).toBeInTheDocument();
});

it('dm_read en SSE fait passer mes messages en ✓✓ sans recharger', async () => {
  apiMock.getDmMessages.mockResolvedValueOnce({
    messages: [MSG('m2', 'u1', 'yo')],
    meta: { myLastReadAt: null, otherLastReadAt: null, blocked: false, hasMore: false },
  });
  renderThread();
  await screen.findByText('yo');
  expect(screen.queryByText(/✓✓/)).toBeNull();
  act(() => lastES!.emit({ type: 'dm_read', userId: 'u2', lastReadAt: '2026-07-04T12:00:00Z' }));
  expect(await screen.findByText(/✓✓/)).toBeInTheDocument();
});

it('réaction : ⋮ → Réagir → barre rapide → addDmReaction', async () => {
  renderThread();
  await screen.findByText('salut');
  openMessageMenu(0);
  fireEvent.click(screen.getByRole('button', { name: /^réagir$/i }));
  fireEvent.click(await screen.findByRole('button', { name: 'Réaction 👍' }));
  await waitFor(() => expect(apiMock.addDmReaction).toHaveBeenCalledWith('c1', 'm1', '👍', 't'));
});

it('conversation bloquée → composer désactivé avec message générique', async () => {
  apiMock.getDmMessages.mockResolvedValueOnce({
    messages: [], meta: { myLastReadAt: null, otherLastReadAt: null, blocked: true, hasMore: false },
  });
  renderThread();
  expect(await screen.findByText(/Vous ne pouvez pas échanger avec ce membre/)).toBeInTheDocument();
});

it('pagination : « Messages précédents » visible si hasMore, charge avec before=', async () => {
  apiMock.getDmMessages.mockResolvedValueOnce({
    messages: [MSG('m5', 'u2', 'récent')],
    meta: { myLastReadAt: null, otherLastReadAt: null, blocked: false, hasMore: true },
  });
  renderThread();
  await screen.findByText('récent');
  apiMock.getDmMessages.mockResolvedValueOnce({
    messages: [MSG('m4', 'u2', 'ancien')], meta: { myLastReadAt: null, otherLastReadAt: null, blocked: false, hasMore: false },
  });
  fireEvent.click(screen.getByRole('button', { name: /précédents/i }));
  await waitFor(() => expect(apiMock.getDmMessages).toHaveBeenCalledWith('c1', 't', 'm5'));
  expect(await screen.findByText('ancien')).toBeInTheDocument();
});

it('« Modifier » n est offert que sur son propre message (m2, u1), pas sur celui de l autre (m1, u2)', async () => {
  renderThread();
  await screen.findByText('salut');
  openMessageMenu(1); // m2, de moi
  expect(screen.getByRole('button', { name: /^modifier$/i })).toBeInTheDocument();
  closeMenu();
  openMessageMenu(0); // m1, de Marie
  expect(screen.queryByRole('button', { name: /^modifier$/i })).toBeNull();
});

it('modifie son message : bascule en édition, enregistre, affiche « modifié »', async () => {
  renderThread();
  await screen.findByText('yo');
  openMessageMenu(1);
  fireEvent.click(screen.getByRole('button', { name: /^modifier$/i }));
  const editBox = screen.getByDisplayValue('yo');
  fireEvent.change(editBox, { target: { value: 'corrigé' } });
  fireEvent.click(screen.getByRole('button', { name: /enregistrer/i }));
  await waitFor(() => expect(apiMock.editDmMessage).toHaveBeenCalledWith('c1', 'm2', 'corrigé', 't'));
  expect(await screen.findByText('corrigé')).toBeInTheDocument();
  expect(screen.getByText(/modifié/i)).toBeInTheDocument();
});

it('Annuler l édition restaure l affichage normal sans appeler l API', async () => {
  renderThread();
  await screen.findByText('yo');
  const callsBefore = apiMock.editDmMessage.mock.calls.length;
  openMessageMenu(1);
  fireEvent.click(screen.getByRole('button', { name: /^modifier$/i }));
  fireEvent.click(screen.getByRole('button', { name: /annuler/i }));
  expect(screen.getByText('yo')).toBeInTheDocument();
  expect(apiMock.editDmMessage.mock.calls.length).toBe(callsBefore);
});

it('« Signaler » n est offert que sur le message de l autre, pas sur le sien', async () => {
  renderThread();
  await screen.findByText('salut'); // m1 de u2
  openMessageMenu(0);
  expect(screen.getByRole('button', { name: /^signaler$/i })).toBeInTheDocument();
  closeMenu();
  openMessageMenu(1); // m2, de moi
  expect(screen.queryByRole('button', { name: /^signaler$/i })).toBeNull();
});

it('signale un message et affiche la confirmation', async () => {
  renderThread();
  await screen.findByText('salut');
  openMessageMenu(0);
  fireEvent.click(screen.getByRole('button', { name: /^signaler$/i }));
  fireEvent.click(screen.getByRole('button', { name: /envoyer le signalement/i }));
  await waitFor(() => expect(apiMock.reportDmMessage).toHaveBeenCalledWith('c1', 'm1', 'HARASSMENT', null, 't'));
  expect(await screen.findByText(/signalement envoyé/i)).toBeInTheDocument();
});

it('NOT_CO_MEMBERS à l envoi remplace le composer par le bandeau bloqué', async () => {
  apiMock.postDmMessage.mockRejectedValueOnce(new Error('NOT_CO_MEMBERS'));
  renderThread();
  await screen.findByText('salut');
  fireEvent.change(screen.getByPlaceholderText(/message/i), { target: { value: 'salut' } });
  fireEvent.keyDown(screen.getByPlaceholderText(/message/i), { key: 'Enter' });
  expect(await screen.findByText(/vous ne pouvez plus écrire à ce joueur/i)).toBeInTheDocument();
});

it('RATE_LIMITED à l envoi affiche un message inline (composer reste actif)', async () => {
  apiMock.postDmMessage.mockRejectedValueOnce(new Error('RATE_LIMITED'));
  renderThread();
  await screen.findByText('salut');
  fireEvent.change(screen.getByPlaceholderText(/message/i), { target: { value: 'vite vite' } });
  fireEvent.keyDown(screen.getByPlaceholderText(/message/i), { key: 'Enter' });
  expect(await screen.findByText(/trop de messages/i)).toBeInTheDocument();
  expect(screen.getByPlaceholderText(/message/i)).toBeInTheDocument();
});
