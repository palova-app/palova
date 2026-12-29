import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PreRegistrationsPanel } from '@/components/admin/members/PreRegistrationsPanel';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { api } from '@/lib/api';

jest.mock('@/lib/api', () => ({
  ...jest.requireActual('@/lib/api'),
  api: {
    adminListPreRegistrations: jest.fn(),
    adminAcceptPreRegistration: jest.fn(),
    adminRefusePreRegistration: jest.fn(),
  },
}));

const user = { id: 'u1', firstName: 'Marie', lastName: 'Dupont', email: 'm@x.fr', avatarUrl: null };
const row = (over: object) => ({
  id: 'r1', status: 'PENDING', comment: 'Pour Léa et Tom', decisionNote: null, createdAt: '2026-09-27T10:00:00Z', decidedAt: null,
  plan: { id: 'p1', name: 'Offre famille', periodPrice: '190', periodMonths: 12 }, packageTemplate: null, user, ...over,
});

const mount = () => render(<ThemeProvider><PreRegistrationsPanel clubId="c1" token="tok" /></ThemeProvider>);

beforeEach(() => jest.clearAllMocks());

describe('PreRegistrationsPanel', () => {
  it('aucune demande : rien du tout, ni titre ni zéro', async () => {
    (api.adminListPreRegistrations as jest.Mock).mockResolvedValue([]);
    const { container } = mount();
    await waitFor(() => expect(api.adminListPreRegistrations).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it('une demande en attente : joueur, offre, prix, commentaire ; Accepter recharge', async () => {
    (api.adminListPreRegistrations as jest.Mock).mockResolvedValueOnce([row({})]).mockResolvedValue([]);
    (api.adminAcceptPreRegistration as jest.Mock).mockResolvedValue({ id: 'r1', status: 'ACCEPTED' });
    mount();
    expect(await screen.findByText('Marie Dupont')).toBeInTheDocument();
    expect(screen.getByText(/Offre famille · 190,00 €/)).toBeInTheDocument();
    expect(screen.getByText('« Pour Léa et Tom »')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Accepter la demande de Marie Dupont' }));
    await waitFor(() => expect(api.adminAcceptPreRegistration).toHaveBeenCalledWith('c1', 'r1', 'tok'));
    await waitFor(() => expect(api.adminListPreRegistrations).toHaveBeenCalledTimes(2));
  });

  it('Refuser demande un mot facultatif, puis refuse', async () => {
    (api.adminListPreRegistrations as jest.Mock).mockResolvedValue([row({})]);
    (api.adminRefusePreRegistration as jest.Mock).mockResolvedValue({ id: 'r1', status: 'REFUSED' });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Refuser la demande de Marie Dupont' }));
    fireEvent.change(screen.getByRole('textbox', { name: /Un mot pour le joueur/ }), { target: { value: 'Complet' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer le refus' }));
    await waitFor(() => expect(api.adminRefusePreRegistration).toHaveBeenCalledWith('c1', 'r1', 'Complet', 'tok'));
  });

  it('une demande acceptée : « Encaisser » emmène à la caisse avec le joueur et l’offre', async () => {
    (api.adminListPreRegistrations as jest.Mock).mockResolvedValue([row({ status: 'ACCEPTED' })]);
    mount();
    const link = await screen.findByRole('link', { name: 'Encaisser Offre famille pour Marie Dupont' });
    expect(link).toHaveAttribute('href', '/admin/caisse?buyer=u1&offer=subscription%3Ap1');
    expect(screen.getByText('Acceptées — à encaisser')).toBeInTheDocument();
  });

  it('un refus du serveur s’affiche sous la ligne', async () => {
    (api.adminListPreRegistrations as jest.Mock).mockResolvedValue([row({})]);
    (api.adminAcceptPreRegistration as jest.Mock).mockRejectedValue(new Error('PRE_REGISTRATION_NOT_PENDING'));
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Accepter la demande de Marie Dupont' }));
    expect(await screen.findByText('Cette demande a déjà été traitée.')).toBeInTheDocument();
  });
});
