import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ContactSheet } from '@/components/tournament/ContactSheet';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { api } from '@/lib/api';

jest.mock('@/lib/api');
jest.mock('@/components/chat/MessageThread', () => ({
  MessageThread: (p: { conversationId: string; initialDraft?: string; token: string; viewerUserId: string; other?: { userId: string } }) => (
    <div data-testid="thread" data-conv={p.conversationId} data-draft={p.initialDraft ?? ''}
      data-token={p.token} data-viewer={p.viewerUserId} data-other-id={p.other?.userId ?? ''} />
  ),
}));

beforeEach(() => jest.clearAllMocks());

const conv = { id: 'conv-1', other: { userId: 'u2', firstName: 'Kevin', lastName: 'V', avatarUrl: null } };

it('monte le fil avec le brouillon, sans jamais emettre palova:open-dm', async () => {
  const spy = jest.fn();
  window.addEventListener('palova:open-dm', spy);
  (api.getMyProfile as jest.Mock).mockResolvedValue({ id: 'me' });
  render(
    <ThemeProvider>
      <ContactSheet conversation={conv as never} viewerToken="t" draft="Bonjour Kevin" onClose={jest.fn()} />
    </ThemeProvider>,
  );
  const thread = await screen.findByTestId('thread');
  expect(thread).toHaveAttribute('data-conv', 'conv-1');
  expect(thread).toHaveAttribute('data-draft', 'Bonjour Kevin');
  expect(thread).toHaveAttribute('data-token', 't');
  expect(thread).toHaveAttribute('data-viewer', 'me');
  expect(thread).toHaveAttribute('data-other-id', 'u2');
  expect(spy).not.toHaveBeenCalled();
  window.removeEventListener('palova:open-dm', spy);
});

it('affiche le nom du destinataire dans l\'entete', async () => {
  (api.getMyProfile as jest.Mock).mockResolvedValue({ id: 'me' });
  render(
    <ThemeProvider>
      <ContactSheet conversation={conv as never} viewerToken="t" draft={undefined} onClose={jest.fn()} />
    </ThemeProvider>,
  );
  expect(await screen.findByText('Kevin V')).toBeInTheDocument();
});

it('n\'appelle getMyProfile qu\'une fois', async () => {
  (api.getMyProfile as jest.Mock).mockResolvedValue({ id: 'me' });
  const { rerender } = render(
    <ThemeProvider>
      <ContactSheet conversation={conv as never} viewerToken="t" draft={undefined} onClose={jest.fn()} />
    </ThemeProvider>,
  );
  await screen.findByTestId('thread');
  rerender(
    <ThemeProvider>
      <ContactSheet conversation={conv as never} viewerToken="t" draft="autre" onClose={jest.fn()} />
    </ThemeProvider>,
  );
  await waitFor(() => expect(api.getMyProfile).toHaveBeenCalledTimes(1));
});

it('affiche une erreur avec Réessayer si getMyProfile echoue, et rejoue l\'appel', async () => {
  (api.getMyProfile as jest.Mock).mockRejectedValueOnce(new Error('NETWORK'));
  render(
    <ThemeProvider>
      <ContactSheet conversation={conv as never} viewerToken="t" draft={undefined} onClose={jest.fn()} />
    </ThemeProvider>,
  );
  expect(await screen.findByText('Impossible de charger la conversation.')).toBeInTheDocument();
  expect(screen.queryByTestId('thread')).not.toBeInTheDocument();

  (api.getMyProfile as jest.Mock).mockResolvedValueOnce({ id: 'me' });
  await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
  await screen.findByTestId('thread');
  expect(api.getMyProfile).toHaveBeenCalledTimes(2);
});
