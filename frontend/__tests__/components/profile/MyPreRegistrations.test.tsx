import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MyPreRegistrations } from '@/components/profile/MyPreRegistrations';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { api } from '@/lib/api';

jest.mock('@/lib/api', () => ({
  ...jest.requireActual('@/lib/api'),
  api: { getMyPreRegistrations: jest.fn(), cancelMyPreRegistration: jest.fn() },
}));

const row = (over: object) => ({
  id: 'r1', status: 'PENDING', comment: null, decisionNote: null, createdAt: '', decidedAt: null,
  plan: { id: 'p1', name: 'Offre famille', periodPrice: '190', periodMonths: 12 }, packageTemplate: null, ...over,
});
const mount = () => render(<ThemeProvider><MyPreRegistrations slug="tc" token="tok" /></ThemeProvider>);

beforeEach(() => jest.clearAllMocks());

describe('MyPreRegistrations', () => {
  it('aucune demande : rien n’est rendu', async () => {
    (api.getMyPreRegistrations as jest.Mock).mockResolvedValue([]);
    const { container } = mount();
    await waitFor(() => expect(api.getMyPreRegistrations).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it('en attente : l’état et « Annuler la demande », qui annule puis recharge', async () => {
    (api.getMyPreRegistrations as jest.Mock).mockResolvedValueOnce([row({})]).mockResolvedValue([]);
    (api.cancelMyPreRegistration as jest.Mock).mockResolvedValue({ id: 'r1', status: 'CANCELLED' });
    mount();
    expect(await screen.findByText('En attente du club')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Annuler la demande' }));
    await waitFor(() => expect(api.cancelMyPreRegistration).toHaveBeenCalledWith('tc', 'r1', 'tok'));
    await waitFor(() => expect(api.getMyPreRegistrations).toHaveBeenCalledTimes(2));
  });

  it('acceptée : « à régler au club », sans bouton', async () => {
    (api.getMyPreRegistrations as jest.Mock).mockResolvedValue([row({ status: 'ACCEPTED' })]);
    mount();
    expect(await screen.findByText('Acceptée — à régler au club')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Annuler la demande' })).toBeNull();
  });

  it('refusée : le mot du club est affiché', async () => {
    (api.getMyPreRegistrations as jest.Mock).mockResolvedValue([row({ status: 'REFUSED', decisionNote: 'Complet cette saison' })]);
    mount();
    expect(await screen.findByText('« Complet cette saison »')).toBeInTheDocument();
  });
});
