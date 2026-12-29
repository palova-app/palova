import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GroupChatThread } from '@/components/chat/GroupChatThread';
import { api } from '@/lib/api';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';

// EventSource + groupChatStreamUrl — même convention que les autres suites de chat.
let lastES: FakeES | null = null;
class FakeES {
  url: string; onmessage: ((e: { data: string }) => void) | null = null; onerror: (() => void) | null = null;
  constructor(url: string) { this.url = url; lastES = this; }
  close() {}
  emit(obj: unknown) { this.onmessage?.({ data: JSON.stringify(obj) }); }
}
(global as unknown as { EventSource: unknown }).EventSource = FakeES;

// jsdom n'implémente pas URL.createObjectURL (préview locale avant envoi dans MessageComposer,
// que ce fil monte désormais à la place de son champ maison d'une seule ligne).
Object.defineProperty(URL, 'createObjectURL', { value: jest.fn(() => 'blob:preview'), configurable: true });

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

// Depuis la refonte « langage WhatsApp », les gestes d'un message ne traînent plus sous la
// bulle : ils vivent derrière son ⋮ (le fil de fixture n'a qu'un message, index 0).
const openMessageMenu = async (index = 0) =>
  fireEvent.click((await screen.findAllByRole('button', { name: /^Actions — message de/ }))[index]);

it('appelle getTournamentGroupChat au montage et affiche les messages existants', async () => {
  (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(view);
  wrap(<GroupChatThread kind="tournament" slug="demo" objectId="t1" token="t" viewerUserId="u1" />);
  await waitFor(() => expect(api.getTournamentGroupChat).toHaveBeenCalledWith('demo', 't1', 't'));
  expect(await screen.findByText('Salut !')).toBeInTheDocument();
});

it('marque le fil lu au chargement', async () => {
  (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(view);
  wrap(<GroupChatThread kind="tournament" slug="demo" objectId="t1" token="t" viewerUserId="u1" />);
  await waitFor(() => expect(api.markInboxRead).toHaveBeenCalledWith('group', 't1', 't', 'tournament'));
});

it('remonte la vue chargée via onLoaded', async () => {
  (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(view);
  const onLoaded = jest.fn();
  wrap(<GroupChatThread kind="tournament" slug="demo" objectId="t1" token="t" viewerUserId="u1" onLoaded={onLoaded} />);
  await waitFor(() => expect(onLoaded).toHaveBeenCalledWith(view));
});

it('envoie un message texte et le fait remonter via onMessage', async () => {
  (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(view);
  (api.postTournamentGroupChatMessage as jest.Mock).mockResolvedValue({ id: 'm2', authorId: 'u1', authorName: 'Moi', authorAvatarUrl: null, body: 'Hello', imageUrl: null, createdAt: new Date().toISOString(), editedAt: null, deleted: false });
  const onMessage = jest.fn();
  wrap(<GroupChatThread kind="tournament" slug="demo" objectId="t1" token="t" viewerUserId="u1" onMessage={onMessage} />);
  await userEvent.type(await screen.findByPlaceholderText(/écrire/i), 'Hello');
  await userEvent.click(screen.getByRole('button', { name: /envoyer/i }));
  await waitFor(() => expect(api.postTournamentGroupChatMessage).toHaveBeenCalledWith('demo', 't1', 'Hello', 't'));
  expect(await screen.findByText('Hello')).toBeInTheDocument();
  expect(onMessage).toHaveBeenCalledWith(expect.objectContaining({ id: 'm2', body: 'Hello' }));
});

it('groupe fermé : composer désactivé, bannière visible', async () => {
  (api.getTournamentGroupChat as jest.Mock).mockResolvedValue({ ...view, closed: true, closedByName: 'Le staff' });
  wrap(<GroupChatThread kind="tournament" slug="demo" objectId="t1" token="t" viewerUserId="u1" />);
  expect(await screen.findByText(/fermé par le staff/i)).toBeInTheDocument();
  expect(screen.queryByPlaceholderText(/écrire/i)).not.toBeInTheDocument();
});

it('paires cachées jusqu’au jour J : pas de champ, la règle est dite', async () => {
  (api.getTournamentGroupChat as jest.Mock).mockResolvedValue({ ...view, announceOnly: true });
  wrap(<GroupChatThread kind="tournament" slug="demo" objectId="t1" token="t" viewerUserId="u1" />);
  expect(await screen.findByText(/seul le juge-arbitre écrit dans ce groupe/i)).toBeInTheDocument();
  expect(screen.queryByPlaceholderText(/écrire/i)).not.toBeInTheDocument();
});

it('event : appelle getEventGroupChat et les méthodes api.*Event*', async () => {
  (api.getEventGroupChat as jest.Mock).mockResolvedValue(view);
  (api.postEventGroupChatMessage as jest.Mock).mockResolvedValue({ id: 'm3', authorId: 'u1', authorName: 'Moi', authorAvatarUrl: null, body: 'Hi', imageUrl: null, createdAt: new Date().toISOString(), editedAt: null, deleted: false });
  wrap(<GroupChatThread kind="event" slug="demo" objectId="e1" token="t" viewerUserId="u1" />);
  await waitFor(() => expect(api.getEventGroupChat).toHaveBeenCalledWith('demo', 'e1', 't'));
  await userEvent.type(await screen.findByPlaceholderText(/écrire/i), 'Hi');
  await userEvent.click(screen.getByRole('button', { name: /envoyer/i }));
  await waitFor(() => expect(api.postEventGroupChatMessage).toHaveBeenCalledWith('demo', 'e1', 'Hi', 't'));
});

it('joindre une photo appelle sendImage puis onMessage', async () => {
  (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(view);
  (api.uploadTournamentGroupChatImage as jest.Mock).mockResolvedValue({ id: 'm4', authorId: 'u1', authorName: 'Moi', authorAvatarUrl: null, body: '', imageUrl: 'gc1/x.jpg', createdAt: new Date().toISOString(), editedAt: null, deleted: false });
  const onMessage = jest.fn();
  wrap(<GroupChatThread kind="tournament" slug="demo" objectId="t1" token="t" viewerUserId="u1" onMessage={onMessage} />);
  const file = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
  // Le composeur partagé MET LA PHOTO EN ATTENTE (aperçu) : elle part au clic sur Envoyer,
  // là où le champ maison du groupe la téléversait à la seconde où on la choisissait.
  await userEvent.upload(await screen.findByLabelText(/choisir une photo/i), file);
  expect(await screen.findByAltText(/aperçu de la photo/i)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
  await waitFor(() => expect(api.uploadTournamentGroupChatImage).toHaveBeenCalled());
  expect(onMessage).toHaveBeenCalledWith(expect.objectContaining({ id: 'm4' }));
});

it('affiche une image reçue avec une src authentifiée', async () => {
  const viewWithImage = { ...view, messages: [{ ...view.messages[0], body: '', imageUrl: 'gc1/x.jpg' }] };
  (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(viewWithImage);
  wrap(<GroupChatThread kind="tournament" slug="demo" objectId="t1" token="t" viewerUserId="u1" />);
  expect(await screen.findByRole('img', { name: /photo de léa girard/i })).toBeInTheDocument();
});

// ============================================================================
describe('flux SSE temps réel', () => {
  it('reçoit un message en SSE et l ajoute au fil', async () => {
    (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(view);
    wrap(<GroupChatThread kind="tournament" slug="demo" objectId="t1" token="t" viewerUserId="u1" />);
    await screen.findByText('Salut !');
    expect(lastES).not.toBeNull();
    lastES!.emit({ type: 'group_chat_message', message: { id: 'm9', authorId: 'u3', authorName: 'Zoé W', authorAvatarUrl: null, body: 'coucou', imageUrl: null, createdAt: new Date().toISOString(), editedAt: null, deleted: false } });
    expect(await screen.findByText('coucou')).toBeInTheDocument();
  });

  it('un message SSE d’un AUTRE marque le fil lu', async () => {
    (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(view);
    wrap(<GroupChatThread kind="tournament" slug="demo" objectId="t1" token="t" viewerUserId="u1" />);
    await screen.findByText('Salut !');
    (api.markInboxRead as jest.Mock).mockClear();
    lastES!.emit({ type: 'group_chat_message', message: { id: 'm9', authorId: 'u3', authorName: 'Zoé W', authorAvatarUrl: null, body: 'coucou', imageUrl: null, createdAt: new Date().toISOString(), editedAt: null, deleted: false } });
    await waitFor(() => expect(api.markInboxRead).toHaveBeenCalledWith('group', 't1', 't', 'tournament'));
  });

  it('rend une pierre tombale pour un message supprimé reçu en SSE', async () => {
    (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(view);
    wrap(<GroupChatThread kind="tournament" slug="demo" objectId="t1" token="t" viewerUserId="u1" />);
    await screen.findByText('Salut !');
    expect(lastES).not.toBeNull();
    lastES!.emit({ type: 'group_chat_deleted', message: { id: 'm1', authorId: 'u2', authorName: 'Léa Girard', authorAvatarUrl: null, body: '', imageUrl: null, createdAt: view.messages[0].createdAt, editedAt: null, deleted: true } });
    expect(await screen.findByText(/message supprimé/i)).toBeInTheDocument();
    expect(screen.queryByText('Salut !')).not.toBeInTheDocument();
  });

  it("n'affiche pas deux fois son propre message quand l'écho SSE arrive après l'envoi", async () => {
    (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(view);
    (api.postTournamentGroupChatMessage as jest.Mock).mockResolvedValue({ id: 'm2', authorId: 'u1', authorName: 'Moi', authorAvatarUrl: null, body: 'Hello', imageUrl: null, createdAt: new Date().toISOString(), editedAt: null, deleted: false });
    wrap(<GroupChatThread kind="tournament" slug="demo" objectId="t1" token="t" viewerUserId="u1" />);
    await userEvent.type(await screen.findByPlaceholderText(/écrire/i), 'Hello');
    await userEvent.click(screen.getByRole('button', { name: /envoyer/i }));
    await screen.findByText('Hello');

    // Le serveur diffuse aussi ce message à l'émetteur — même id, ne doit pas dupliquer.
    lastES!.emit({ type: 'group_chat_message', message: { id: 'm2', authorId: 'u1', authorName: 'Moi', authorAvatarUrl: null, body: 'Hello', imageUrl: null, createdAt: new Date().toISOString(), editedAt: null, deleted: false } });
    await waitFor(() => expect(screen.getAllByText('Hello')).toHaveLength(1));
  });
});

// ============================================================================
describe('signalement', () => {
  it('« Signaler » n est offert que sur le message d un autre, pas sur le sien', async () => {
    (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(view);
    (api.postTournamentGroupChatMessage as jest.Mock).mockResolvedValue({ id: 'm2', authorId: 'u1', authorName: 'Moi', authorAvatarUrl: null, body: 'Hello', imageUrl: null, createdAt: new Date().toISOString(), editedAt: null, deleted: false });
    wrap(<GroupChatThread kind="tournament" slug="demo" objectId="t1" token="t" viewerUserId="u1" />);
    // m1 (Léa, u2) : pas moi -> Signaler offert.
    await openMessageMenu(0);
    expect(screen.getByRole('button', { name: /^signaler$/i })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('menu-overlay'));

    // Mon propre message (u1) n'offre rien de tel.
    await userEvent.type(screen.getByPlaceholderText(/écrire/i), 'Hello');
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
    await screen.findByText('Hello');
    await openMessageMenu(1);
    expect(screen.queryByRole('button', { name: /^signaler$/i })).toBeNull();
  });

  it('signale un message : ouvre ReportDialog, envoie le motif, confirme', async () => {
    (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(view);
    wrap(<GroupChatThread kind="tournament" slug="demo" objectId="t1" token="t" viewerUserId="u1" />);
    await openMessageMenu(0);
    fireEvent.click(screen.getByRole('button', { name: /^signaler$/i }));
    fireEvent.click(screen.getByRole('button', { name: /envoyer le signalement/i }));
    await waitFor(() => expect(api.reportGroupChatMessage).toHaveBeenCalledWith('tournament', 'demo', 't1', 'm1', 'HARASSMENT', null, 't'));
    expect(await screen.findByText(/signalement envoyé/i)).toBeInTheDocument();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// ÉDITION / SUPPRESSION
// ─────────────────────────────────────────────────────────────────────────────

// Le fil de fixture est signé 'u2' : ce viewer-là en est l'auteur.
const asAuthor = { ...view, messages: [{ ...view.messages[0], authorId: 'u2' }] };

it('l’auteur corrige son message depuis le fil', async () => {
  (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(asAuthor);
  (api.editGroupChatMessage as jest.Mock).mockResolvedValue({
    ...asAuthor.messages[0], body: 'RDV 10h', editedAt: new Date().toISOString(),
  });
  wrap(<GroupChatThread kind="tournament" slug="demo" objectId="t1" token="tok" viewerUserId="u2" />);

  await openMessageMenu(0);
  fireEvent.click(screen.getByRole('button', { name: /^modifier$/i }));
  fireEvent.change(screen.getByLabelText(/modifier le message/i), { target: { value: 'RDV 10h' } });
  fireEvent.click(screen.getByRole('button', { name: /enregistrer/i }));

  await waitFor(() => expect(api.editGroupChatMessage).toHaveBeenCalledWith('tournament', 'demo', 't1', 'm1', 'RDV 10h', 'tok'));
  expect(await screen.findByText('RDV 10h')).toBeInTheDocument();
  // « modifié » a rejoint l'heure DANS la bulle, au lieu d'une ligne d'en-tête au-dessus.
  expect(screen.getByText(/modifié/)).toBeInTheDocument();
});

it('l’auteur supprime son message après confirmation', async () => {
  (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(asAuthor);
  (api.deleteGroupChatMessage as jest.Mock).mockResolvedValue({ ...asAuthor.messages[0], body: '', deleted: true });
  wrap(<GroupChatThread kind="tournament" slug="demo" objectId="t1" token="tok" viewerUserId="u2" />);

  await openMessageMenu(0);
  fireEvent.click(screen.getByRole('button', { name: /^supprimer$/i }));
  const confirm = (await screen.findByText(/ce message sera retiré/i)).closest('[role="dialog"]')!;
  fireEvent.click(within(confirm as HTMLElement).getByRole('button', { name: 'Supprimer' }));

  await waitFor(() => expect(api.deleteGroupChatMessage).toHaveBeenCalledWith('tournament', 'demo', 't1', 'm1', 'tok'));
  expect(await screen.findByText(/message supprimé/i)).toBeInTheDocument();
});

it('on ne modifie ni ne supprime le message d’un AUTRE — on le signale', async () => {
  // viewerUserId 'u1' n'est ni l'auteur ('u2') ni l'hôte ('ref1').
  (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(asAuthor);
  wrap(<GroupChatThread kind="tournament" slug="demo" objectId="t1" token="tok" viewerUserId="u1" />);

  await screen.findByText('Salut !');
  await openMessageMenu(0);
  expect(screen.queryByRole('button', { name: /^modifier$/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^supprimer$/i })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^signaler$/i })).toBeInTheDocument();
});

it('l’HÔTE peut retirer le message d’un autre, sans pouvoir le réécrire', async () => {
  (api.getTournamentGroupChat as jest.Mock).mockResolvedValue(asAuthor);
  wrap(<GroupChatThread kind="tournament" slug="demo" objectId="t1" token="tok" viewerUserId="ref1" />);

  await openMessageMenu(0);
  expect(screen.getByRole('button', { name: /^supprimer$/i })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^modifier$/i })).not.toBeInTheDocument();
});

// Miroir du serveur : l'édition suit le groupe ouvert, la suppression reste offerte.
it('groupe FERMÉ : plus de « Modifier », mais « Supprimer » demeure', async () => {
  (api.getTournamentGroupChat as jest.Mock).mockResolvedValue({ ...asAuthor, closed: true, closedByName: 'Le staff' });
  wrap(<GroupChatThread kind="tournament" slug="demo" objectId="t1" token="tok" viewerUserId="u2" />);

  await screen.findByText('Salut !');
  await openMessageMenu(0);
  expect(screen.queryByRole('button', { name: /^modifier$/i })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^supprimer$/i })).toBeInTheDocument();
});
