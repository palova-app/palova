import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import AdminSupportPage from '@/app/admin/support/page';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';

jest.mock('@/lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 't', ready: true }) }));
jest.mock('@/lib/club/ClubProvider', () => ({ useClub: () => ({ slug: 'padel-arena-paris', club: { id: 'club-demo', name: 'Padel Arena Paris', accentColor: '#d6ff3f' } }) }));

jest.mock('@/lib/api', () => ({
  assetUrl: (u: string) => u,
  api: { adminCreateSupportTicket: jest.fn(), getClubFaq: jest.fn().mockResolvedValue({ socle: [], custom: [] }) },
}));

jest.mock('@/components/ui/Markdown', () => ({ Markdown: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

beforeEach(() => {
  const { api } = require('@/lib/api');
  api.adminCreateSupportTicket.mockClear();
});

function renderPage() {
  return render(<ThemeProvider><AdminSupportPage /></ThemeProvider>);
}

/** Le formulaire vit désormais dans le 2e onglet — l'aide est l'onglet par défaut. */
function openWriteTab() {
  fireEvent.click(screen.getByRole('button', { name: 'Nous écrire' }));
}

function fillAndSubmit() {
  openWriteTab();
  fireEvent.click(screen.getByRole('button', { name: 'Bug' }));
  fireEvent.change(screen.getByLabelText('Sujet'), { target: { value: 'Planning cassé' } });
  fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Le planning ne charge plus sur mobile.' } });
  fireEvent.click(screen.getByRole('button', { name: /envoyer/i }));
}

it('ouvre sur l’onglet Aide', () => {
  renderPage();
  expect(screen.getByRole('button', { name: 'Aide' })).toBeInTheDocument();
  expect(screen.getByLabelText('Rechercher dans l’aide')).toBeInTheDocument();
});

it('bascule sur « Nous écrire » et y garde le formulaire', () => {
  renderPage();
  openWriteTab();
  expect(screen.getByLabelText('Sujet')).toBeInTheDocument();
  expect(screen.getByText(/votre nom, votre email et le nom du club sont transmis/i)).toBeInTheDocument();
});

it('respecte ?tab=ecrire', () => {
  window.history.replaceState(null, '', '/admin/support?tab=ecrire');
  renderPage();
  expect(screen.getByLabelText('Sujet')).toBeInTheDocument();
  window.history.replaceState(null, '', '/');
});

it('envoie le ticket et affiche le numéro', async () => {
  const { api } = require('@/lib/api');
  api.adminCreateSupportTicket.mockResolvedValue({ number: 42 });
  renderPage();
  fillAndSubmit();
  await waitFor(() => expect(api.adminCreateSupportTicket).toHaveBeenCalledWith(
    'club-demo',
    { category: 'BUG', subject: 'Planning cassé', description: 'Le planning ne charge plus sur mobile.', files: [] },
    't',
  ));
  expect(await screen.findByText(/#42/)).toBeInTheDocument();
});

it('transmet les pièces jointes sélectionnées', async () => {
  const { api } = require('@/lib/api');
  api.adminCreateSupportTicket.mockResolvedValue({ number: 9 });
  renderPage();
  openWriteTab();
  const input = screen.getByLabelText('Ajouter une pièce jointe') as HTMLInputElement;
  const file = new File([new Uint8Array(10)], 'erreur.png', { type: 'image/png' });
  fireEvent.change(input, { target: { files: [file] } });
  fireEvent.click(screen.getByRole('button', { name: 'Bug' }));
  fireEvent.change(screen.getByLabelText('Sujet'), { target: { value: 'Planning cassé' } });
  fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Le planning ne charge plus sur mobile.' } });
  fireEvent.click(screen.getByRole('button', { name: /envoyer/i }));
  await waitFor(() => expect(api.adminCreateSupportTicket).toHaveBeenCalledWith(
    'club-demo',
    expect.objectContaining({ files: [file] }),
    't',
  ));
});

it('succès sans numéro (repli backend) : message sans référence', async () => {
  const { api } = require('@/lib/api');
  api.adminCreateSupportTicket.mockResolvedValue({ number: null });
  renderPage();
  fillAndSubmit();
  const status = await screen.findByRole('status');
  expect(status.textContent).toMatch(/demande transmise/i);
  expect(status.textContent).not.toContain('#');
});

it('RATE_LIMITED → message dédié', async () => {
  const { api } = require('@/lib/api');
  api.adminCreateSupportTicket.mockRejectedValue(new Error('RATE_LIMITED'));
  renderPage();
  fillAndSubmit();
  expect(await screen.findByText(/réessayez dans une heure/i)).toBeInTheDocument();
});

it('validation locale : sujet trop court → pas d appel API', () => {
  const { api } = require('@/lib/api');
  renderPage();
  openWriteTab();
  fireEvent.change(screen.getByLabelText('Sujet'), { target: { value: 'ab' } });
  fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Une description valide.' } });
  fireEvent.click(screen.getByRole('button', { name: /envoyer/i }));
  expect(screen.getByText(/3 caractères min/i)).toBeInTheDocument();
  expect(api.adminCreateSupportTicket).not.toHaveBeenCalled();
});
