import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MessagesHub } from '@/components/chat/MessagesHub';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';

class FakeES { onmessage: unknown = null; onerror: unknown = null; close() {} }
(global as unknown as { EventSource: unknown }).EventSource = FakeES;

// Déclaration de fonction (hoistée) : la factory jest.mock ci-dessous l'évalue avant les const.
// CONV() = ce que renvoie openConversation (DM, deeplink/« Nouveau ») ; INBOX_ROW() = ce que
// renvoie getInbox (la boîte de réception, DTO commun aux 3 familles) pour la MÊME conversation
// — MessagesHub ne recompose plus lui-même une liste depuis listConversations.
function CONV() {
  return {
    id: 'c1', other: { userId: 'u2', firstName: 'Marie', lastName: 'Dupont', avatarUrl: null },
    clubId: 'club-demo', lastMessageAt: '2026-07-04T10:00:00Z', unreadCount: 2,
    lastMessage: { body: 'on joue ?', hasImage: false, mine: false, deleted: false },
  };
}
function INBOX_ROW(c: ReturnType<typeof CONV> = CONV()) {
  return {
    kind: 'dm' as const, id: c.id, club: null,
    title: `${c.other.firstName} ${c.other.lastName}`,
    avatar: { firstName: c.other.firstName, lastName: c.other.lastName, avatarUrl: c.other.avatarUrl, seed: c.other.userId },
    lastMessage: c.lastMessage, lastMessageAt: c.lastMessageAt ?? '', unreadCount: c.unreadCount,
    state: 'open' as const, stateLabel: null,
  };
}

jest.mock('@/lib/api', () => ({
  assetUrl: (p: string | null) => p,
  conversationStreamUrl: () => 'http://x/stream',
  notificationsStreamUrl: () => 'http://x/notif',
  dmImageUrl: () => 'http://x/img',
  api: {
    getInbox: jest.fn().mockResolvedValue([INBOX_ROW()]),
    openConversation: jest.fn().mockResolvedValue(CONV()),
    getDmMessages: jest.fn().mockResolvedValue({ messages: [], meta: { myLastReadAt: null, otherLastReadAt: null, blocked: false, hasMore: false } }),
    markConversationRead: jest.fn().mockResolvedValue({ lastReadAt: 'x' }),
    listBlockedUsers: jest.fn().mockResolvedValue([]),
    blockUser: jest.fn().mockResolvedValue({ blocked: true }),
    unblockUser: jest.fn().mockResolvedValue({ blocked: false }),
    postDmMessage: jest.fn(), uploadDmImage: jest.fn(), sendTyping: jest.fn().mockResolvedValue({ ok: true }),
    addDmReaction: jest.fn(), removeDmReaction: jest.fn(), deleteDmMessage: jest.fn(),
    listClubFriends: jest.fn().mockResolvedValue([]),
    searchClubMembers: jest.fn().mockResolvedValue([]),
  },
}));
const apiMock = jest.requireMock('@/lib/api').api;

// jsdom = mobile par défaut (matchMedia stubé) → parcours liste → fil.
const renderHub = (over = {}) => render(
  <ThemeProvider><MessagesHub token="t" viewerUserId="u1" clubSlug="demo" {...over} /></ThemeProvider>,
);

// Le pseudo a été retiré du site (2026-07-29) : le payload le porte encore, l'affichage non.
// Les fixtures GARDENT un pseudo exprès — c'est ce qui verrouille le fait qu'il est ignoré.
it('affiche Prénom Nom dans l en-tête du fil même si le payload porte un pseudo', async () => {
  const conv = { ...CONV(), other: { ...CONV().other, pseudo: 'padlo' } };
  apiMock.getInbox.mockResolvedValueOnce([INBOX_ROW(conv)]);
  apiMock.openConversation.mockResolvedValueOnce(conv);
  renderHub();
  fireEvent.click(await screen.findByText('Marie Dupont'));
  await waitFor(() => expect(apiMock.getDmMessages).toHaveBeenCalledWith('c1', 't'));
  expect(await screen.findByText('Marie Dupont')).toBeInTheDocument();
  expect(screen.queryByText('padlo')).not.toBeInTheDocument();
});

// Raccord manquant : depuis un fil, on ne pouvait pas revenir à la fiche de son interlocuteur
// (donc ni son niveau ni ses stats) — les deux surfaces s'ignoraient.
it("l'en-tête du fil renvoie à la fiche du joueur", async () => {
  renderHub();
  fireEvent.click(await screen.findByText('Marie Dupont'));
  await waitFor(() => expect(apiMock.getDmMessages).toHaveBeenCalledWith('c1', 't'));
  expect(await screen.findByRole('link', { name: 'Marie Dupont' })).toHaveAttribute('href', '/joueurs/u2');
});

it('affiche Prénom Nom dans la liste des membres bloqués même si le payload porte un pseudo', async () => {
  apiMock.listBlockedUsers.mockResolvedValue([{ userId: 'u9', firstName: 'Paul', lastName: 'R', pseudo: 'padlo', avatarUrl: null }]);
  renderHub();
  await screen.findByText('Marie Dupont');
  fireEvent.click(screen.getByRole('button', { name: /membres bloqués/i }));
  expect(await screen.findByText('Paul R')).toBeInTheDocument();
  expect(screen.queryByText('padlo')).not.toBeInTheDocument();
});

it('liste les conversations avec aperçu et badge de non-lus', async () => {
  renderHub();
  expect(await screen.findByText('Marie Dupont')).toBeInTheDocument();
  expect(screen.getByText('on joue ?')).toBeInTheDocument();
  expect(screen.getByText('2')).toBeInTheDocument();
});

it('un échec réseau affiche un message distinct de « Aucune conversation » + un bouton Réessayer', async () => {
  apiMock.getInbox.mockRejectedValueOnce(new Error('network'));
  renderHub();
  await screen.findByText(/impossible de charger vos conversations/i);
  expect(screen.queryByText(/aucune conversation/i)).not.toBeInTheDocument();

  apiMock.getInbox.mockResolvedValueOnce([INBOX_ROW()]);
  fireEvent.click(screen.getByRole('button', { name: /réessayer/i }));
  await screen.findByText('Marie Dupont');
});

it('tap sur une conversation → ouvre le fil (mobile) puis retour', async () => {
  renderHub();
  fireEvent.click(await screen.findByText('Marie Dupont'));
  await waitFor(() => expect(apiMock.getDmMessages).toHaveBeenCalledWith('c1', 't'));
  fireEvent.click(screen.getByRole('button', { name: /retour/i }));
  expect(await screen.findByText('on joue ?')).toBeInTheDocument();
});

it('deeplink initialWith → openConversation puis fil ouvert', async () => {
  renderHub({ initialWith: 'u2' });
  await waitFor(() => expect(apiMock.openConversation).toHaveBeenCalledWith('u2', 't', 'demo'));
  await waitFor(() => expect(apiMock.getDmMessages).toHaveBeenCalled());
});

it('deeplink refusé (DM_DISABLED) affiche un bandeau d\'erreur explicite', async () => {
  apiMock.openConversation.mockRejectedValue(new Error('DM_DISABLED'));
  renderHub({ initialWith: 'u9' });
  expect(await screen.findByRole('alert')).toHaveTextContent("Ce joueur n'accepte pas les messages privés.");
});

it('sélectionner une conversation après un deeplink refusé efface le bandeau', async () => {
  apiMock.openConversation.mockRejectedValue(new Error('DM_DISABLED'));
  renderHub({ initialWith: 'u9' });
  await screen.findByRole('alert');
  fireEvent.click(await screen.findByText('Marie Dupont'));
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
});

it('menu ⋮ de l\'en-tête du fil : « Bloquer ce membre » → blockUser après confirmation', async () => {
  renderHub();
  fireEvent.click(await screen.findByText('Marie Dupont'));
  await waitFor(() => expect(apiMock.getDmMessages).toHaveBeenCalled());
  fireEvent.click(screen.getByRole('button', { name: /options de la conversation/i }));
  fireEvent.click(await screen.findByRole('menuitem', { name: /bloquer/i }));
  fireEvent.click(await screen.findByRole('button', { name: /^bloquer$/i })); // ConfirmDialog
  await waitFor(() => expect(apiMock.blockUser).toHaveBeenCalledWith('u2', 't'));
});

it('« Membres bloqués » liste et débloque', async () => {
  apiMock.listBlockedUsers.mockResolvedValue([{ userId: 'u9', firstName: 'Paul', lastName: 'R', avatarUrl: null }]);
  renderHub();
  await screen.findByText('Marie Dupont');
  fireEvent.click(screen.getByRole('button', { name: /membres bloqués/i }));
  expect(await screen.findByText('Paul R')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /débloquer/i }));
  await waitFor(() => expect(apiMock.unblockUser).toHaveBeenCalledWith('u9', 't'));
});

it('bouton « Nouveau » ouvre le panneau, sélectionner un membre ouvre son fil et ferme le panneau', async () => {
  apiMock.searchClubMembers.mockResolvedValue([{ id: 'u5', firstName: 'Nina', lastName: 'K' }]);
  apiMock.openConversation.mockResolvedValue({
    id: 'c2', other: { userId: 'u5', firstName: 'Nina', lastName: 'K', avatarUrl: null },
    clubId: 'club-demo', lastMessageAt: null, unreadCount: 0, lastMessage: null,
  });
  renderHub();
  await screen.findByText('Marie Dupont');
  fireEvent.click(screen.getByRole('button', { name: 'Nouvelle conversation' }));
  fireEvent.change(await screen.findByPlaceholderText('Rechercher un membre…'), { target: { value: 'nina' } });
  fireEvent.click(await screen.findByText('Nina K'));
  await waitFor(() => expect(apiMock.openConversation).toHaveBeenCalledWith('u5', 't', 'demo'));
  expect(screen.queryByRole('dialog', { name: 'Nouvelle conversation' })).not.toBeInTheDocument();
  await waitFor(() => expect(apiMock.getDmMessages).toHaveBeenCalledWith('c2', 't'));
});

it('sans clubSlug, le bouton « Nouveau » est masqué', async () => {
  renderHub({ clubSlug: null });
  await screen.findByText('Marie Dupont');
  expect(screen.queryByRole('button', { name: 'Nouvelle conversation' })).not.toBeInTheDocument();
});

it('deeplink avec draft : le brouillon est pré-rempli dans le fil ouvert', async () => {
  apiMock.getInbox.mockResolvedValue([INBOX_ROW()]);
  apiMock.openConversation.mockResolvedValue(CONV());
  renderHub({ initialWith: 'u2', initialDraft: 'On se fait une partie ?' });
  await waitFor(() => expect(apiMock.openConversation).toHaveBeenCalledWith('u2', 't', 'demo'));
  expect(await screen.findByPlaceholderText('Votre message…')).toHaveValue('On se fait une partie ?');
});

it('sélection d\'une autre conversation après le deeplink : le brouillon ne fuit pas dans la nouvelle sélection', async () => {
  const other = {
    id: 'c4', other: { userId: 'u7', firstName: 'Léo', lastName: 'B', avatarUrl: null },
    clubId: 'club-demo', lastMessageAt: '2026-07-05T09:00:00Z', unreadCount: 0,
    lastMessage: { body: 'salut', hasImage: false, mine: false, deleted: false },
  };
  apiMock.getInbox.mockResolvedValue([INBOX_ROW(), INBOX_ROW(other)]);
  apiMock.openConversation.mockResolvedValue(CONV());
  renderHub({ initialWith: 'u2', initialDraft: 'On se fait une partie ?' });
  await waitFor(() => expect(apiMock.openConversation).toHaveBeenCalledWith('u2', 't', 'demo'));
  expect(await screen.findByPlaceholderText('Votre message…')).toHaveValue('On se fait une partie ?');

  // Retour à la liste (dépile complètement le fil, cf. mobile = `{selected ? thread : list}`),
  // puis sélection MANUELLE d'une conversation différente de celle du deeplink.
  fireEvent.click(screen.getByRole('button', { name: /retour/i }));
  fireEvent.click(await screen.findByText('Léo B'));
  await waitFor(() => expect(apiMock.getDmMessages).toHaveBeenCalledWith('c4', 't'));
  expect(screen.getByPlaceholderText('Votre message…')).toHaveValue('');
});
