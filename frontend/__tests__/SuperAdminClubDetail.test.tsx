import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import SuperAdminClubDetail from '../app/superadmin/clubs/[id]/page';
import { ThemeProvider } from '../lib/theme/ThemeProvider';

jest.mock('next/navigation', () => ({ useParams: () => ({ id: 'club-1' }) }));

const platformClubDetail = jest.fn();
const platformSetSubscriptionTier = jest.fn();
const platformRecountActiveMembers = jest.fn();
const platformSetClubStatus = jest.fn();
const platformSearchImpersonationTargets = jest.fn();
const platformStartImpersonation = jest.fn();
jest.mock('../lib/api', () => ({
  api: {
    platformClubDetail: (...a: unknown[]) => platformClubDetail(...a),
    platformSetSubscriptionTier: (...a: unknown[]) => platformSetSubscriptionTier(...a),
    platformRecountActiveMembers: (...a: unknown[]) => platformRecountActiveMembers(...a),
    platformSearchImpersonationTargets: (...a: unknown[]) => platformSearchImpersonationTargets(...a),
    platformStartImpersonation: (...a: unknown[]) => platformStartImpersonation(...a),
    platformCancelSubscription: jest.fn(),
    platformResumeSubscription: jest.fn(),
    platformSetClubStatus: (...a: unknown[]) => platformSetClubStatus(...a),
    platformSetBillingExempt: jest.fn(),
    platformChangeClubSlug: jest.fn(),
  },
}));
jest.mock('../lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 'tok' }) }));

const mockStartClubImpersonation = jest.fn();
jest.mock('../lib/session/postAuth', () => ({ startClubImpersonation: (...a: unknown[]) => mockStartClubImpersonation(...a) }));

const months = Array.from({ length: 12 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, '0')}`, count: i }));

const withSub = {
  id: 'club-1', slug: 'arena', name: 'Arena', city: 'Paris', address: '', timezone: 'Europe/Paris',
  status: 'ACTIVE', createdAt: '2026-01-01T00:00:00Z', aliases: ['vieux-arena'],
  owners: [{ id: 'u1', email: 'owner@arena.fr', firstName: 'O', lastName: 'M' }],
  counts: { adherents: 48, resources: 5, tournaments: 3, events: 2 },
  stripe: { accountId: 'acct_123', accountStatus: 'ACTIVE' },
  billing: {
    exempt: false, activeMembers: 200, countedAt: null, observedTier: 2, state: 'OK',
    subscription: { status: 'active', tier: 2, interval: 'month', priceCents: 5900, currentPeriodEnd: '2026-08-01T00:00:00Z', cancelAtPeriodEnd: false },
    snapshots: [{ month: '2026-06', activeMembers: 190, tier: 2 }],
    invoices: [{ id: 'inv-1', stripeInvoiceId: 'in_1', amountCents: 5900, currency: 'eur', status: 'paid', tier: 2, interval: 'month', periodStart: null, periodEnd: null, paidAt: '2026-07-01T00:00:00Z', hostedInvoiceUrl: 'https://stripe/i', createdAt: '2026-07-01T00:00:00Z' }],
  },
  activity: { reservationsByMonth: months, reservations30d: 7, lastReservationAt: '2026-07-05T00:00:00Z' },
};

const noSub = {
  ...withSub,
  billing: { ...withSub.billing, state: 'TO_REGULARIZE', subscription: null, invoices: [] },
};

function renderPage() {
  return render(<ThemeProvider><SuperAdminClubDetail /></ThemeProvider>);
}

beforeEach(() => jest.clearAllMocks());

it('affiche identité et membres actifs, sans plus aucune facturation (abonnement supprimé)', async () => {
  platformClubDetail.mockResolvedValue(withSub);
  renderPage();
  expect(await screen.findByRole('heading', { name: 'Arena' })).toBeInTheDocument();
  expect(screen.getByText(/vieux-arena/)).toBeInTheDocument();
  expect(screen.getByText('200')).toBeInTheDocument();
  expect(screen.queryByText(/Voir sur Stripe/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Changer le palier' })).toBeNull();
  expect(screen.queryByRole('button', { name: /Exonérer|Rétablir la facturation/ })).toBeNull();
});

it('affiche le statut Stripe Connect du club', async () => {
  platformClubDetail.mockResolvedValue(withSub);
  renderPage();
  await screen.findByRole('heading', { name: 'Arena' });
  expect(screen.getByText('Stripe Connect actif')).toBeInTheDocument();
});

it('« Non connecté » quand le club n\'a jamais démarré l\'onboarding Stripe Connect', async () => {
  platformClubDetail.mockResolvedValue({ ...withSub, stripe: { accountId: null, accountStatus: 'NONE' } });
  renderPage();
  await screen.findByRole('heading', { name: 'Arena' });
  expect(screen.getByText('Stripe Connect non connecté')).toBeInTheDocument();
});

it('le sous-domaine du club est un lien cliquable, pas juste du texte', async () => {
  platformClubDetail.mockResolvedValue(withSub);
  renderPage();
  await screen.findByRole('heading', { name: 'Arena' });
  const link = screen.getByRole('link', { name: /arena\./ });
  expect(link).toHaveAttribute('href', expect.stringMatching(/^https:\/\/arena\./));
  expect(link).toHaveAttribute('target', '_blank');
});

it('club introuvable (CLUB_NOT_FOUND) → message « introuvable »', async () => {
  platformClubDetail.mockRejectedValue(new Error('CLUB_NOT_FOUND'));
  renderPage();
  expect(await screen.findByText(/introuvable/)).toBeInTheDocument();
});

it('panne réseau (PAS CLUB_NOT_FOUND) → message distinct, ne dit pas que le club est introuvable', async () => {
  platformClubDetail.mockRejectedValue(new Error('HTTP 500'));
  renderPage();
  expect(await screen.findByText(/Impossible de charger la fiche du club/)).toBeInTheDocument();
  expect(screen.queryByText(/introuvable/)).not.toBeInTheDocument();
});

it('un échec de « Suspendre » affiche l\'erreur DANS la modale ouverte', async () => {
  platformClubDetail.mockResolvedValue(withSub);
  platformSetClubStatus.mockRejectedValue(new Error('boom'));
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: 'Suspendre' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Suspendre' }));
  await waitFor(() => expect(platformSetClubStatus).toHaveBeenCalled());
  expect(screen.getByRole('dialog')).toBe(dialog);
  expect(within(dialog).getByText(/Échec de la mise à jour du statut/)).toBeInTheDocument();
});

it('« Recompter » appelle platformRecountActiveMembers et recharge la fiche', async () => {
  platformClubDetail.mockResolvedValue(withSub);
  platformRecountActiveMembers.mockResolvedValue({ id: 'club-1', activeMemberCount: 205, observedTier: 2 });
  renderPage();
  fireEvent.click(await screen.findByRole('button', { name: 'Recompter' }));
  await waitFor(() => expect(platformRecountActiveMembers).toHaveBeenCalledWith('club-1', 'tok'));
  // La fiche est rechargée après le recomptage (deuxième appel à platformClubDetail).
  await waitFor(() => expect(platformClubDetail).toHaveBeenCalledTimes(2));
});

it('recherche des membres et démarre une impersonation au clic', async () => {
  platformClubDetail.mockResolvedValue(withSub);
  platformSearchImpersonationTargets.mockResolvedValue({
    items: [{ userId: 'u-staff', name: 'Léa Roux', email: 'lea@x.fr', role: 'STAFF' }],
  });
  platformStartImpersonation.mockResolvedValue({
    token: 'jeton-emprunt',
    session: { id: 'sess-1', expiresAt: '2026-08-01T00:30:00Z', targetName: 'Léa Roux', clubSlug: 'arena' },
  });
  renderPage();
  await screen.findByRole('heading', { name: 'Arena' });

  fireEvent.change(screen.getByPlaceholderText(/Rechercher un membre/i), { target: { value: 'roux' } });
  await waitFor(() => expect(platformSearchImpersonationTargets).toHaveBeenCalledWith('club-1', 'roux', 'tok'));

  fireEvent.click(await screen.findByRole('button', { name: /Se connecter en tant que Léa Roux/i }));
  await waitFor(() => expect(platformStartImpersonation).toHaveBeenCalledWith('club-1', 'u-staff', undefined, 'tok'));
  expect(mockStartClubImpersonation).toHaveBeenCalledWith('arena', '/admin', 'club-1');
});
