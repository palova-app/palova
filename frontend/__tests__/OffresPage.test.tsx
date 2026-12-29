import { render, screen, waitFor } from '@testing-library/react';
// La page est scindée depuis qu'elle porte des métadonnées (`page.tsx` = server component,
// qui appelle `headers()`) : les tests montent la partie client.
import { OffresClient as OffresPage } from '@/app/offres/OffresClient';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import type { PublicOffers } from '@/lib/api';

// react-markdown est un module ESM-only que ce projet ne transpile pas pour les tests
// (cf. ClubPageView.test.tsx) : le corps publié est rendu tel quel.
jest.mock('@/components/ui/Markdown', () => ({ Markdown: ({ children }: { children: string }) => <div>{children}</div> }));
jest.mock('next/dynamic', () => () => {
  const Stub = () => <div data-testid="stripe-step" />;
  return Stub;
});
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
  usePathname: () => '/offres',
  useSearchParams: () => new URLSearchParams(),
}));

const mockAuth: { token: string | null; clubId: string | null; ready: boolean } = { token: null, clubId: null, ready: true };
jest.mock('@/lib/hooks/useAuth', () => ({ useAuth: () => mockAuth }));

let clubCtx: { club: { name?: string } | null; slug: string | null } = { club: { name: 'Club Démo' }, slug: 'demo' };
jest.mock('@/lib/club/ClubProvider', () => ({ useClub: () => clubCtx }));

jest.mock('@/lib/api', () => ({
  ...jest.requireActual('@/lib/api'),
  api: {
    getClubOffers: jest.fn(),
    getClubPage: jest.fn(),
    getMyMemberships: jest.fn(),
    createOfferPlanIntent: jest.fn(),
    createOfferPackageIntent: jest.fn(),
    confirmOfferPayment: jest.fn(),
  },
}));
import { api } from '@/lib/api';
const mocked = api as jest.Mocked<typeof api>;

const offers: PublicOffers = {
  plans: [{ id: 'pl1', name: 'Abo Or', description: null, imageUrl: null, billingMode: 'RECURRING', periodPrice: '39.00', periodMonths: 1, commitmentMonths: 12, fixedStartAt: null, fixedEndAt: null, saleOpensAt: null, saleClosesAt: null, offPeakOnly: true, benefit: 'INCLUDED', discountPercent: null, dailyCap: null, weeklyCap: null, sportKeys: ['padel'] }],
  packages: [{ id: 'tp1', name: 'Carnet 10', sportKeys: [], description: null, imageUrl: null, kind: 'ENTRIES', price: '90.00', entriesCount: 10, walletAmount: null, validityDays: 365 }],
  onlinePurchase: true,
};

const empty: PublicOffers = { plans: [], packages: [], onlinePurchase: false };

const wrap = () => render(<ThemeProvider><OffresPage /></ThemeProvider>);

describe('page /offres', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clubCtx = { club: { name: 'Club Démo' }, slug: 'demo' };
    mocked.getMyMemberships.mockResolvedValue([]);
  });

  it('club : le texte éditorial ET toutes les formules en vente', async () => {
    mocked.getClubPage.mockResolvedValue({ bodyMarkdown: '# Nos offres\n\nBienvenue au club.', updatedAt: null, isFallback: false } as never);
    mocked.getClubOffers.mockResolvedValue(offers);
    wrap();

    expect(await screen.findByText(/Bienvenue au club\./)).toBeInTheDocument();
    expect(screen.getByText('Abo Or')).toBeInTheDocument();
    expect(screen.getByText('Carnet 10')).toBeInTheDocument();
    // Le compteur dit bien « tout est là » — la page ne cache aucune offre derrière un chevron.
    expect(screen.getByText('2 offres')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Voir plus d’offres/ })).toBeNull();
  });

  it('page non publiée mais des formules en vente : titre maison, jamais « pas encore disponible »', async () => {
    mocked.getClubPage.mockRejectedValue(new Error('PAGE_NOT_FOUND'));
    mocked.getClubOffers.mockResolvedValue(offers);
    wrap();

    expect(await screen.findByRole('heading', { level: 1, name: 'Nos offres' })).toBeInTheDocument();
    expect(screen.getByText('Abo Or')).toBeInTheDocument();
    expect(screen.queryByText(/pas encore disponible/i)).toBeNull();
  });

  it('ni page publiée ni formules : l’état « à venir » est conservé', async () => {
    mocked.getClubPage.mockRejectedValue(new Error('PAGE_NOT_FOUND'));
    mocked.getClubOffers.mockResolvedValue(empty);
    wrap();

    expect(await screen.findByText(/pas encore disponible/i)).toBeInTheDocument();
    expect(screen.queryByText('2 offres')).toBeNull();
  });

  it('plateforme (hors club) : tarifs Palova, aucune offre de club chargée', async () => {
    clubCtx = { club: null, slug: null };
    wrap();

    expect(await screen.findByRole('heading', { name: '0 € par mois.' })).toBeInTheDocument();
    await waitFor(() => expect(mocked.getClubOffers).not.toHaveBeenCalled());
  });
});
