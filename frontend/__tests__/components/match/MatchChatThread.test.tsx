import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MatchChatThread } from '@/components/match/MatchChatThread';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';

let lastES: FakeES | null = null;
class FakeES {
  url: string; onmessage: ((e: { data: string }) => void) | null = null; onerror: (() => void) | null = null;
  constructor(url: string) { this.url = url; lastES = this; }
  close() {}
  emit(obj: unknown) { this.onmessage?.({ data: JSON.stringify(obj) }); }
}
(global as unknown as { EventSource: unknown }).EventSource = FakeES;

// jsdom n'implémente pas URL.createObjectURL (préview locale avant envoi dans MessageComposer).
Object.defineProperty(URL, 'createObjectURL', { value: jest.fn(() => 'blob:preview'), configurable: true });

// Contexte porté par le fil depuis Task 5 (resourceName/startTime/timezone/canModerate) —
// commun à toutes les fixtures ; chaque test ne surcharge que messages/canWrite/canModerate.
const CTX = { resourceName: 'Court 1', startTime: '2026-06-28T10:00:00Z', timezone: 'Europe/Paris' };

jest.mock('@/lib/api', () => ({
  assetUrl: (p: string | null) => p,
  chatStreamUrl: (_s: string, _i: string, _t: string) => 'http://x/stream',
  openMatchChatImageUrl: (_s: string, _i: string, messageId: string, _t: string) => `http://x/image/${messageId}`,
  api: {
    getChatMessages: jest.fn().mockResolvedValue({
      messages: [
        { id: 'm1', author: { userId: 'u2', firstName: 'Bob', lastName: 'Y', avatarUrl: null }, body: 'salut', imageUrl: null, createdAt: '2026-06-28T10:00:00Z', deleted: false },
      ],
      canWrite: true, canModerate: false, resourceName: 'Court 1', startTime: '2026-06-28T10:00:00Z', timezone: 'Europe/Paris',
    }),
    postChatMessage: jest.fn().mockResolvedValue({ id: 'm2', author: { userId: 'u1', firstName: 'Moi', lastName: 'X', avatarUrl: null }, body: 'yo', imageUrl: null, createdAt: '2026-06-28T10:01:00Z', deleted: false }),
    uploadChatImage: jest.fn().mockResolvedValue({ id: 'm3', author: { userId: 'u1', firstName: 'Moi', lastName: 'X', avatarUrl: null }, body: '', imageUrl: 'resa1/xyz.jpg', createdAt: '2026-06-28T10:02:00Z', deleted: false }),
    editChatMessage: jest.fn().mockResolvedValue({ id: 'm2', author: { userId: 'u1', firstName: 'Moi', lastName: 'X', avatarUrl: null }, body: 'corrigé', imageUrl: null, createdAt: '2026-06-28T10:01:00Z', deleted: false, edited: true }),
    deleteChatMessage: jest.fn().mockResolvedValue({}),
    reportChatMessage: jest.fn().mockResolvedValue({ id: 'rep-1' }),
    markInboxRead: jest.fn().mockResolvedValue({ ok: true }),
  },
}));

beforeEach(() => {
  const { api } = require('@/lib/api');
  jest.clearAllMocks();
  api.markInboxRead.mockResolvedValue({ ok: true });
  lastES = null;
});

const baseProps = { slug: 'demo', token: 't', reservationId: 'resa1', viewerUserId: 'u1' };
const renderThread = (over = {}) => render(<ThemeProvider><MatchChatThread {...baseProps} {...over} /></ThemeProvider>);

// Depuis la refonte « langage WhatsApp », les gestes d'un message ne traînent plus sous la
// bulle : ils vivent derrière son ⋮. Index dans l'ordre du fil (0 = m1 de Bob).
const openMessageMenu = (index: number) =>
  fireEvent.click(screen.getAllByRole('button', { name: /^Actions — message de/ })[index]);
const closeMenu = () => fireEvent.click(screen.getByTestId('menu-overlay'));

it('charge et affiche le fil', async () => {
  renderThread();
  expect(await screen.findByText('salut')).toBeInTheDocument();
});

it('appelle getChatMessages et marque le fil lu au chargement', async () => {
  const { api } = require('@/lib/api');
  renderThread();
  await screen.findByText('salut');
  await waitFor(() => expect(api.getChatMessages).toHaveBeenCalledWith('demo', 'resa1', 't'));
  await waitFor(() => expect(api.markInboxRead).toHaveBeenCalledWith('match', 'resa1', 't'));
});

it('remonte le contexte chargé via onLoaded', async () => {
  const onLoaded = jest.fn();
  renderThread({ onLoaded });
  await waitFor(() => expect(onLoaded).toHaveBeenCalledWith(expect.objectContaining(CTX)));
});

// ─── Fil archivé (partie annulée ou redevenue privée) ────────────────────────────────

it('fil en lecture seule : l’historique reste, le champ de saisie disparaît', async () => {
  const { api } = require('@/lib/api');
  api.getChatMessages.mockResolvedValueOnce({
    messages: [
      { id: 'm1', author: { userId: 'u2', firstName: 'Bob', lastName: 'Y', avatarUrl: null }, body: 'salut', imageUrl: null, createdAt: '2026-06-28T10:00:00Z', deleted: false },
    ],
    canWrite: false, canModerate: false, ...CTX,
  });
  renderThread();

  expect(await screen.findByText('salut')).toBeInTheDocument();
  expect(screen.queryByPlaceholderText(/message/i)).not.toBeInTheDocument();
  expect(screen.getByText(/terminée ou annulée/i)).toBeInTheDocument();
});

it('une erreur d’envoi inconnue se dit (elle échouait en silence)', async () => {
  const { api } = require('@/lib/api');
  api.postChatMessage.mockRejectedValueOnce(new Error('BOOM_UNEXPECTED'));
  renderThread();
  await screen.findByText('salut');

  fireEvent.change(screen.getByPlaceholderText(/message/i), { target: { value: 'yo' } });
  fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }));

  expect(await screen.findByText(/échoué/i)).toBeInTheDocument();
  expect(screen.queryByText(/BOOM_UNEXPECTED/)).not.toBeInTheDocument();
});

it('MATCH_CHAT_CLOSED reçu à l’envoi referme la saisie sur-le-champ', async () => {
  const { api } = require('@/lib/api');
  api.postChatMessage.mockRejectedValueOnce(new Error('MATCH_CHAT_CLOSED'));
  renderThread();
  await screen.findByText('salut');

  fireEvent.change(screen.getByPlaceholderText(/message/i), { target: { value: 'yo' } });
  fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }));

  await waitFor(() => expect(screen.queryByPlaceholderText(/message/i)).not.toBeInTheDocument());
  expect(screen.getByText(/lecture seule/i)).toBeInTheDocument();
});

it('envoie un message (optimiste) et appelle l API', async () => {
  const { api } = require('@/lib/api');
  renderThread();
  await screen.findByText('salut');
  fireEvent.change(screen.getByPlaceholderText(/message/i), { target: { value: 'yo' } });
  fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
  await waitFor(() => expect(api.postChatMessage).toHaveBeenCalledWith('demo', 'resa1', 'yo', 't'));
});

it('reçoit un message en SSE et l ajoute au fil', async () => {
  renderThread();
  await screen.findByText('salut');
  act(() => lastES!.emit({ type: 'chat_message', message: { id: 'm9', author: { userId: 'u3', firstName: 'Zoe', lastName: 'W', avatarUrl: null }, body: 'coucou', createdAt: '2026-06-28T10:02:00Z', deleted: false } }));
  expect(await screen.findByText('coucou')).toBeInTheDocument();
});

it('un message SSE d’un AUTRE marque le fil lu', async () => {
  const { api } = require('@/lib/api');
  renderThread();
  await screen.findByText('salut');
  api.markInboxRead.mockClear();
  act(() => lastES!.emit({ type: 'chat_message', message: { id: 'm9', author: { userId: 'u3', firstName: 'Zoe', lastName: 'W', avatarUrl: null }, body: 'coucou', createdAt: '2026-06-28T10:02:00Z', deleted: false } }));
  await waitFor(() => expect(api.markInboxRead).toHaveBeenCalledWith('match', 'resa1', 't'));
});

it('rend une pierre tombale pour un message supprimé reçu en SSE', async () => {
  renderThread();
  await screen.findByText('salut');
  act(() => lastES!.emit({ type: 'chat_deleted', message: { id: 'm1', author: { userId: 'u2', firstName: 'Bob', lastName: 'Y', avatarUrl: null }, body: '', createdAt: '2026-06-28T10:00:00Z', deleted: true } }));
  expect(await screen.findByText(/message supprimé/i)).toBeInTheDocument();
});

it('insère un emoji dans le champ via le sélecteur (desktop)', async () => {
  // MessageComposer ne montre le bouton emoji qu'en desktop — forcer matchMedia.
  (window.matchMedia as unknown as jest.Mock) = jest.fn().mockReturnValue({
    matches: true, addEventListener: jest.fn(), removeEventListener: jest.fn(),
  });
  renderThread();
  await screen.findByText('salut');
  const input = screen.getByPlaceholderText(/message/i) as HTMLTextAreaElement;
  fireEvent.change(input, { target: { value: 'bravo ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Emojis' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Emoji 🎾' }));
  expect(input.value).toBe('bravo 🎾');
});

it('« Signaler » n est offert que sur le message d un autre, pas sur le sien', async () => {
  const { api } = require('@/lib/api');
  renderThread();
  await screen.findByText('salut'); // message de u2 (Bob)
  openMessageMenu(0);
  expect(screen.getByRole('button', { name: /^signaler$/i })).toBeInTheDocument();
  closeMenu();

  fireEvent.change(screen.getByPlaceholderText(/message/i), { target: { value: 'yo' } });
  fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
  await waitFor(() => expect(api.postChatMessage).toHaveBeenCalled());
  await screen.findByText('yo');
  openMessageMenu(1); // mon message
  expect(screen.queryByRole('button', { name: /^signaler$/i })).toBeNull();
});

it('signale un message : ouvre ReportDialog, envoie le motif, confirme', async () => {
  const { api } = require('@/lib/api');
  renderThread();
  await screen.findByText('salut');
  openMessageMenu(0);
  fireEvent.click(screen.getByRole('button', { name: /^signaler$/i }));
  fireEvent.click(screen.getByRole('button', { name: /envoyer le signalement/i }));
  await waitFor(() => expect(api.reportChatMessage).toHaveBeenCalledWith('demo', 'resa1', 'm1', 'HARASSMENT', null, 't'));
  expect(await screen.findByText(/signalement envoyé/i)).toBeInTheDocument();
});

it('« Modifier » n est offert que sur son propre message envoyé, pas sur celui d un autre', async () => {
  renderThread();
  await screen.findByText('salut');
  fireEvent.change(screen.getByPlaceholderText(/message/i), { target: { value: 'yo' } });
  fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
  await screen.findByText('yo'); // mon message (u1)
  openMessageMenu(1);
  expect(screen.getByRole('button', { name: /^modifier$/i })).toBeInTheDocument();
  closeMenu();
  openMessageMenu(0); // message de Bob
  expect(screen.queryByRole('button', { name: /^modifier$/i })).toBeNull();
});

it('modifie son message : bascule en édition, enregistre, met à jour le fil (« modifié »)', async () => {
  const { api } = require('@/lib/api');
  renderThread();
  await screen.findByText('salut');
  fireEvent.change(screen.getByPlaceholderText(/message/i), { target: { value: 'yo' } });
  fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
  await screen.findByText('yo');

  openMessageMenu(1);
  fireEvent.click(screen.getByRole('button', { name: /^modifier$/i }));
  const editBox = screen.getByDisplayValue('yo');
  fireEvent.change(editBox, { target: { value: 'corrigé' } });
  fireEvent.click(screen.getByRole('button', { name: /enregistrer/i }));

  await waitFor(() => expect(api.editChatMessage).toHaveBeenCalledWith('demo', 'resa1', 'm2', 'corrigé', 't'));
  expect(await screen.findByText('corrigé')).toBeInTheDocument();
  expect(screen.getByText(/modifié/i)).toBeInTheDocument();
});

it('échec de la modification : reste en édition avec un message d erreur', async () => {
  const { api } = require('@/lib/api');
  api.editChatMessage.mockRejectedValueOnce(new Error('boom'));
  renderThread();
  await screen.findByText('salut');
  fireEvent.change(screen.getByPlaceholderText(/message/i), { target: { value: 'yo' } });
  fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
  await screen.findByText('yo');

  openMessageMenu(1);
  fireEvent.click(screen.getByRole('button', { name: /^modifier$/i }));
  fireEvent.click(screen.getByRole('button', { name: /enregistrer/i }));
  expect(await screen.findByText(/échec de la modification/i)).toBeInTheDocument();
  expect(screen.getByDisplayValue('yo')).toBeInTheDocument(); // toujours en édition
});

it('RATE_LIMITED à l envoi affiche un message inline', async () => {
  const { api } = require('@/lib/api');
  api.postChatMessage.mockRejectedValueOnce(new Error('RATE_LIMITED'));
  renderThread();
  await screen.findByText('salut');
  fireEvent.change(screen.getByPlaceholderText(/message/i), { target: { value: 'trop vite' } });
  fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
  expect(await screen.findByText(/trop de messages/i)).toBeInTheDocument();
});

// Retrait du pseudo (2026-07-29) : la fixture en garde un EXPRÈS — le payload le porte
// encore — pour verrouiller que l'en-tête reste sur le prénom de l'auteur.
it('l’en-tête du message nomme l’auteur par son prénom, pseudo ignoré', async () => {
  const { api } = require('@/lib/api');
  api.getChatMessages.mockResolvedValueOnce({
    messages: [
      { id: 'm1', author: { userId: 'u2', firstName: 'Bob', lastName: 'Y', avatarUrl: null, pseudo: 'SmashMaster' }, body: 'salut', createdAt: '2026-06-28T10:00:00Z', deleted: false },
    ],
    canWrite: true, canModerate: false, ...CTX,
  });
  renderThread();
  expect(await screen.findByText('Bob')).toBeInTheDocument();
  expect(screen.queryByText(/SmashMaster/)).not.toBeInTheDocument();
});

it('envoie une photo via le composer partagé et l affiche dans le fil', async () => {
  const { api } = require('@/lib/api');
  renderThread();
  await screen.findByText('salut');
  const file = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
  const fileInput = screen.getByLabelText(/choisir une photo/i) as HTMLInputElement;
  fireEvent.change(fileInput, { target: { files: [file] } });
  fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
  await waitFor(() => expect(api.uploadChatImage).toHaveBeenCalledWith('demo', 'resa1', file, '', 't'));
  const img = await screen.findByAltText('Photo de Moi');
  expect(img).toHaveAttribute('src', 'http://x/image/m3');
});
