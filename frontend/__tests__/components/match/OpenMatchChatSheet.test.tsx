import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { OpenMatchChatSheet } from '@/components/match/OpenMatchChatSheet';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';

// OpenMatchChatSheet monte MatchChatThread pour son corps : le chrome (voile, en-tête, geste
// « un panneau ancré prend le coin ») est ce que cette suite teste ; le corps est couvert par
// MatchChatThread.test.tsx (message list, composer, édition/suppression/signalement, SSE).
let lastES: FakeES | null = null;
class FakeES {
  url: string; onmessage: ((e: { data: string }) => void) | null = null; onerror: (() => void) | null = null;
  constructor(url: string) { this.url = url; lastES = this; }
  close() {}
}
(global as unknown as { EventSource: unknown }).EventSource = FakeES;

const push = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: jest.fn(), back: jest.fn() }),
}));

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
    postChatMessage: jest.fn(),
    uploadChatImage: jest.fn(),
    editChatMessage: jest.fn(),
    deleteChatMessage: jest.fn(),
    reportChatMessage: jest.fn().mockResolvedValue({ id: 'rep-1' }),
    markInboxRead: jest.fn().mockResolvedValue({ ok: true }),
  },
}));

beforeEach(() => { jest.clearAllMocks(); lastES = null; });

const baseProps = { slug: 'demo', token: 't', reservationId: 'resa1', viewerUserId: 'u1', onClose: jest.fn() };
const renderSheet = (over = {}) => render(<ThemeProvider><OpenMatchChatSheet {...baseProps} {...over} /></ThemeProvider>);

it('affiche un titre neutre puis le titre chargé (terrain · date)', async () => {
  renderSheet();
  expect(screen.getByText('Discussion')).toBeInTheDocument();
  expect(await screen.findByText(/Court 1 ·/)).toBeInTheDocument();
});

it('ferme au clic sur ×', async () => {
  const onClose = jest.fn();
  renderSheet({ onClose });
  fireEvent.click(screen.getByRole('button', { name: 'Fermer' }));
  expect(onClose).toHaveBeenCalled();
});

it('signale son ouverture pour fermer le widget DM ancré au même coin', () => {
  const spy = jest.fn();
  window.addEventListener('palova:open-match-chat', spy);
  renderSheet();
  expect(spy).toHaveBeenCalledTimes(1);
  window.removeEventListener('palova:open-match-chat', spy);
});

it('se ferme quand un DM s’ouvre pendant qu’elle est affichée', () => {
  const onClose = jest.fn();
  renderSheet({ onClose });
  window.dispatchEvent(new Event('palova:open-dm'));
  expect(onClose).toHaveBeenCalled();
});

it('rend le corps du fil (MatchChatThread) : les messages s’affichent', async () => {
  renderSheet();
  expect(await screen.findByText('salut')).toBeInTheDocument();
});

it('« Agrandir » ferme la feuille et navigue vers /parties/{id}?chat=1', async () => {
  const onClose = jest.fn();
  renderSheet({ onClose });
  await screen.findByText('salut');
  fireEvent.click(screen.getByRole('button', { name: /agrandir/i }));
  expect(onClose).toHaveBeenCalled();
  expect(push).toHaveBeenCalledWith('/parties/resa1?chat=1');
});

it('cliquer dans ReportDialog ne ferme PAS la feuille de discussion (pas de bubbling vers onClose)', async () => {
  const onClose = jest.fn();
  renderSheet({ onClose });
  await screen.findByText('salut');
  // Le geste vit derrière le ⋮ du message depuis la refonte « langage WhatsApp ».
  fireEvent.click(screen.getByRole('button', { name: /^Actions — message de/ }));
  fireEvent.click(screen.getByRole('button', { name: /^signaler$/i }));
  fireEvent.click(screen.getByRole('radio', { name: /spam/i }));
  fireEvent.click(screen.getByRole('button', { name: /envoyer le signalement/i }));
  await screen.findByText(/signalement envoyé/i);
  expect(onClose).not.toHaveBeenCalled();
});
