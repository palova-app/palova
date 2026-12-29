import { render, screen, waitFor } from '@testing-library/react';
import { PromotionsPanel as AdminPromotionsPage } from '../../../components/admin/promotions/PromotionsPanel';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

jest.mock('../../../lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 'tok', ready: true }) }));
jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => ({ club: { id: 'club-1' } }) }));
jest.mock('../../../lib/api', () => ({
  api: {
    adminGetPromotions: jest.fn(),
    adminGetResources: jest.fn(),
    adminCreatePromotion: jest.fn(),
    adminUpdatePromotion: jest.fn(),
    adminDeletePromotion: jest.fn(),
  },
}));
import { api } from '../../../lib/api';

const promo = {
  id: 'promo-1', name: 'Promo été', startDate: '2026-08-01', endDate: '2026-08-31',
  windowStart: null, windowEnd: null, kind: 'PERCENT', percentOff: 20, fixedPrice: null,
  enabled: true, resourceIds: [], createdAt: '2026-07-01T00:00:00Z',
};

beforeEach(() => {
  jest.clearAllMocks();
  (api.adminGetPromotions as jest.Mock).mockResolvedValue([promo]);
  (api.adminGetResources as jest.Mock).mockResolvedValue([{ id: 'court-1', name: 'Court 1' }]);
});

const mount = () => render(<ThemeProvider><AdminPromotionsPage /></ThemeProvider>);

it('affiche la promo', async () => {
  mount();
  // Le titre « Promotions » est désormais porté par l'onglet d'« Offres & tarifs », pas par le panneau.
  expect(await screen.findByText('Promo été')).toBeInTheDocument();
});

it('charge les promotions et les terrains au montage', async () => {
  mount();
  await waitFor(() => expect(api.adminGetPromotions).toHaveBeenCalledWith('club-1', 'tok'));
  expect(api.adminGetResources).toHaveBeenCalledWith('club-1', 'tok');
});
