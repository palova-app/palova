import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import AdminBroadcastPage from '@/app/admin/broadcast/page';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { api } from '@/lib/api';

jest.mock('@/lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 't', ready: true }) }));
jest.mock('@/lib/club/ClubProvider', () => ({ useClub: () => ({ club: { id: 'club-demo' } }) }));
jest.mock('@/components/admin/email/RichEmailEditor', () => ({
  RichEmailEditor: ({ value, onChange }: { value: string; onChange: (s: string) => void }) =>
    <textarea aria-label="Message" value={value} onChange={(e) => onChange(e.target.value)} />,
}));
jest.mock('@/components/admin/email/EmailPreview', () => ({
  EmailPreview: ({ html }: { html: string }) => <div data-testid="preview">{html}</div>,
}));
jest.mock('@/lib/api', () => ({
  assetUrl: (u: string) => u,
  api: { getClubBroadcasts: jest.fn(), sendClubBroadcast: jest.fn(), previewClubBroadcast: jest.fn(),
    adminUploadEmailImage: jest.fn(), broadcastAudience: jest.fn(), adminGetMembers: jest.fn(), getMyProfile: jest.fn() },
}));

const mocked = api as jest.Mocked<typeof api>;
const audience = { total: 12, email: 7, inApp: 10, push: 3, excluded: 2,
  emailUnavailable: 2, emailConsentMissing: 3, ignored: 0,
  emailCapacity: { enabled: false, dailyLimit: null, monthlyLimit: null, available: 0, providerRemaining: null } };
const delivery = { state: 'COMPLETED', channels: { email: false, inApp: true, push: true },
  total: 12, processed: 12, inAppCreated: 10, pushAttempted: 3, emailAttempted: 0, failed: 0, skipped: 2 };
function renderPage() { return render(<ThemeProvider><AdminBroadcastPage /></ThemeProvider>); }
async function ready() { await screen.findByText('12 membres ciblés'); }
function fill() {
  fireEvent.change(screen.getByPlaceholderText('Titre du message'), { target: { value: 'Mon titre' } });
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: '<p>Mon message</p>' } });
}
const notify = () => screen.getByRole('button', { name: 'Notifier les membres' });
const switchFor = (label: string) => screen.getByText(label).closest('[role="switch"]') as HTMLElement;

beforeEach(() => {
  jest.clearAllMocks(); localStorage.clear(); sessionStorage.clear();
  mocked.getMyProfile.mockResolvedValue({ id: 'staff-1' } as never);
  mocked.getClubBroadcasts.mockResolvedValue({ recipientCount: 42, items: [
    { id: 'old', title: 'Tournoi de printemps', body: 'Inscription ouverte', kind: 'INFO', recipientCount: 38, url: null, createdAt: '2026-06-01T10:00:00Z' },
    { id: 'partial', title: 'Offre été', body: 'Un message', kind: 'COMMERCIAL', recipientCount: 12, url: null,
      createdAt: '2026-06-02T10:00:00Z', delivery: { ...delivery, state: 'PARTIAL', failed: 2 } },
  ] } as never);
  mocked.previewClubBroadcast.mockResolvedValue({ html: 'Aperçu Camille', subject: 'Titre', sampleName: 'Camille Durand', sampleIsFictional: true });
  mocked.broadcastAudience.mockResolvedValue(audience);
  mocked.sendClubBroadcast.mockResolvedValue({ recipientCount: 12, broadcastId: 'b2', delivery } as never);
  mocked.adminGetMembers.mockResolvedValue([
    { userId: 'u1', firstName: 'Inès', lastName: 'André', email: 'ines@example.org', status: 'ACTIVE', hasActiveSubscription: true },
    { userId: 'u2', firstName: 'Paul', lastName: 'Martin', email: 'paul@example.org', status: 'ACTIVE', hasActiveSubscription: false },
    { userId: 'blocked', firstName: 'Bloqué', lastName: 'Membre', email: 'b@example.org', status: 'BLOCKED' },
  ] as never);
});

it('rend l’aperçu même si les emails sont bloqués, et explique les exclusions et la capacité', async () => {
  renderPage(); await ready();
  expect(await screen.findByTestId('preview')).toHaveTextContent('Aperçu Camille');
  expect(switchFor('Email')).toHaveAttribute('aria-disabled', 'true');
  fireEvent.keyDown(switchFor('Email'), { key: 'Enter' });
  expect(switchFor('Email')).toHaveAttribute('aria-checked', 'false');
  expect(screen.getByText(/7 éligibles à l’email/)).toHaveTextContent('3 sans accord email');
  expect(screen.getByText(/0 email disponible/)).toBeInTheDocument();
  expect(mocked.sendClubBroadcast).not.toHaveBeenCalled();
});

it('revalide l’audience avant de notifier, envoie les notifications seules et rend leur résultat', async () => {
  renderPage(); await ready(); fill();
  fireEvent.click(notify());
  expect(await screen.findByRole('dialog')).toHaveTextContent('Aucun email ne sera envoyé');
  fireEvent.click(screen.getByRole('button', { name: 'Confirmer les notifications' }));
  await waitFor(() => expect(mocked.sendClubBroadcast).toHaveBeenCalledWith('club-demo', {
    title: 'Mon titre', bodyHtml: '<p>Mon message</p>', channels: { email: false, inApp: true, push: true }, kind: 'INFO',
  }, 't'));
  expect(await screen.findByText('Traitement terminé · 10 notifications créées. Aucun email envoyé.')).toBeInTheDocument();
});

it('refuse l’envoi si l’audience change pendant la confirmation', async () => {
  renderPage(); await ready(); fill(); fireEvent.click(notify());
  mocked.broadcastAudience.mockResolvedValueOnce({ ...audience, total: 11 });
  fireEvent.click(screen.getByRole('button', { name: 'Confirmer les notifications' }));
  expect(await screen.findByText(/L’audience a changé/)).toBeInTheDocument();
  expect(mocked.sendClubBroadcast).not.toHaveBeenCalled();
});

it('exige une audience chargée, du texte et un canal effectif', async () => {
  renderPage();
  fill(); expect(notify()).toBeDisabled();
  await ready(); expect(notify()).not.toBeDisabled();
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: '<p></p>' } });
  expect(notify()).toBeDisabled();
  fill();
  fireEvent.click(switchFor("Notification dans l'appli"));
  expect(switchFor('Notification push')).toHaveAttribute('aria-checked', 'false');
  expect(notify()).toBeDisabled();
});

it('une panne du calcul d’audience bloque les notifications et propose de recalculer', async () => {
  mocked.broadcastAudience.mockRejectedValueOnce(new Error('Network error'));
  renderPage(); fill();
  expect(await screen.findByRole('alert')).toHaveTextContent('Audience indisponible');
  expect(notify()).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Recalculer' }));
  await ready(); expect(notify()).not.toBeDisabled();
});

it('sélectionne les abonnés depuis la recherche, sans proposer les membres bloqués', async () => {
  renderPage(); await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Choisir les destinataires' }));
  expect(await screen.findByLabelText('Inès André')).toBeInTheDocument();
  expect(screen.queryByLabelText('Bloqué Membre')).toBeNull();
  fireEvent.change(screen.getByLabelText('Groupe'), { target: { value: 'subscribed' } });
  expect(screen.queryByLabelText('Paul Martin')).toBeNull();
  fireEvent.change(screen.getByPlaceholderText('Nom ou email'), { target: { value: 'ines' } });
  fireEvent.click(screen.getByRole('button', { name: 'Ajouter les 1 résultats' }));
  await waitFor(() => expect(mocked.broadcastAudience).toHaveBeenLastCalledWith('club-demo',
    expect.objectContaining({ recipientUserIds: ['u1'] }), 't'));
});

it('retirer le dernier destinataire conserve une cible vide, jamais tout le club', async () => {
  sessionStorage.setItem('palova:broadcast-recipients', JSON.stringify([{ userId: 'u1', name: 'Inès André' }]));
  renderPage(); await ready(); fill();
  fireEvent.click(screen.getByRole('button', { name: 'Retirer Inès André' }));
  expect(screen.getByText(/Aucun destinataire/)).toBeInTheDocument();
  expect(notify()).toBeDisabled();
  await waitFor(() => expect(mocked.broadcastAudience).toHaveBeenLastCalledWith('club-demo',
    expect.objectContaining({ recipientUserIds: [] }), 't'));
});

it('sauvegarde et reprend un brouillon isolé par compte et club sans déclencher un envoi', async () => {
  const view = renderPage(); await ready(); fill();
  fireEvent.click(screen.getByRole('button', { name: 'Sauvegarder le brouillon' }));
  expect(JSON.parse(localStorage.getItem('palova:broadcast-draft:club-demo:staff-1')!).title).toBe('Mon titre');
  view.unmount(); renderPage(); await ready();
  expect(screen.getByPlaceholderText('Titre du message')).toHaveValue('');
  fireEvent.click(screen.getByRole('button', { name: 'Reprendre le brouillon' }));
  expect(screen.getByPlaceholderText('Titre du message')).toHaveValue('Mon titre');
  expect(mocked.sendClubBroadcast).not.toHaveBeenCalled();
});

it('filtre l’historique et ne présente pas une ancienne diffusion comme livrée', async () => {
  renderPage(); await ready();
  expect(screen.getByText('Suivi indisponible pour cet ancien message')).toBeInTheDocument();
  expect(screen.getByText('Terminé avec 2 échecs')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Filtrer l’historique'), { target: { value: 'issues' } });
  expect(screen.queryByText('Tournoi de printemps')).toBeNull();
  expect(screen.getByText('Offre été')).toBeInTheDocument();
});

it('ignore une réponse d’audience dépassée après un changement de catégorie', async () => {
  let resolveOld!: (v: typeof audience) => void;
  mocked.broadcastAudience.mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve; }));
  renderPage();
  await waitFor(() => expect(mocked.broadcastAudience).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole('button', { name: 'Commercial' }));
  await ready();
  await act(async () => resolveOld({ ...audience, total: 999 }));
  expect(screen.queryByText('999 membres ciblés')).toBeNull();
});

it('signale une panne d’aperçu au lieu de garder une ancienne version affichée', async () => {
  renderPage(); await ready(); await screen.findByTestId('preview');
  mocked.previewClubBroadcast.mockRejectedValueOnce(new Error('Preview failed'));
  fill();
  expect(screen.queryByTestId('preview')).toBeNull();
  expect(await screen.findByRole('alert')).toBeInTheDocument();
});
