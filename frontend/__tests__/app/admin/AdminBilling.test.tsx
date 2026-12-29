import { render, screen, waitFor } from '@testing-library/react';
import AdminPlatformFeesPage from '@/app/admin/billing/page';

jest.mock('@/lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 't', ready: true }) }));
jest.mock('@/lib/club/ClubProvider', () => ({ useClub: () => ({ club: { id: 'club-1', slug: 'club' } }) }));
jest.mock('@/lib/theme/ThemeProvider', () => ({
  useTheme: () => ({ th: {
    fontUI: '', fontDisplay: '', fontMono: '', text: '#000', textMute: '#555', textFaint: '#999',
    bg: '#fff', bgElev: '#fff', line: '#eee', accent: '#06c',
  } }),
}));

jest.mock('@/lib/api', () => ({ api: { adminGetPlatformFees: jest.fn(), adminPlatformFeeInvoice: jest.fn() } }));
import { api } from '@/lib/api';

const STATEMENT = {
  month: '2026-11', totalCents: 50, count: 2,
  lines: [
    { paymentId: 'p1', createdAt: '2026-11-10T10:00:00Z', feeCents: 40, receiptNo: 12, clubAmount: '40.00', refunded: false },
    { paymentId: 'p2', createdAt: '2026-11-05T10:00:00Z', feeCents: 10, receiptNo: 9, clubAmount: '6.25', refunded: true },
  ],
  months: [{ month: '2026-11', totalCents: 50 }],
  vatNotice: 'TVA non applicable, art. 293 B du CGI',
  invoice: { available: false, number: null },
};

describe('Page « Frais Palova » (ex-Abonnement Palova)', () => {
  beforeEach(() => { jest.clearAllMocks(); });

  it('affiche le total du mois, le détail et la mention TVA', async () => {
    (api.adminGetPlatformFees as jest.Mock).mockResolvedValue(STATEMENT);
    render(<AdminPlatformFeesPage />);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Frais Palova' })).toBeInTheDocument());
    expect(screen.getByText('0,50 €')).toBeInTheDocument();
    expect(screen.getByText('2 paiements en ligne concernés')).toBeInTheDocument();
    expect(screen.getByText('40,00 €')).toBeInTheDocument();
    // Le paiement remboursé au joueur se voit comme tel.
    expect(screen.getByText('remboursé')).toBeInTheDocument();
    expect(screen.getByText(/TVA non applicable, art\. 293 B du CGI/)).toBeInTheDocument();
    expect(screen.getByText(/gratuit pour votre club/)).toBeInTheDocument();
  });

  it('mois clos : bouton de téléchargement de la facture', async () => {
    (api.adminGetPlatformFees as jest.Mock).mockResolvedValue({ ...STATEMENT, month: '2026-10', invoice: { available: true, number: 'PAL-2026-00001' } });
    render(<AdminPlatformFeesPage />);
    expect(await screen.findByRole('button', { name: 'Télécharger la facture (PDF)' })).toBeInTheDocument();
    expect(screen.getByText('N° PAL-2026-00001')).toBeInTheDocument();
  });

  it('mois en cours : la facture viendra le 1er', async () => {
    (api.adminGetPlatformFees as jest.Mock).mockResolvedValue(STATEMENT);
    render(<AdminPlatformFeesPage />);
    expect(await screen.findByText(/disponible le 1er du mois prochain/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Télécharger/ })).toBeNull();
  });

  it('aucun frais : message clair', async () => {
    (api.adminGetPlatformFees as jest.Mock).mockResolvedValue({ ...STATEMENT, totalCents: 0, count: 0, lines: [], months: [] });
    render(<AdminPlatformFeesPage />);
    await waitFor(() => expect(screen.getByText('Aucun frais ce mois-ci.')).toBeInTheDocument());
  });

  it('staff (403) : message réservé aux administrateurs', async () => {
    (api.adminGetPlatformFees as jest.Mock).mockRejectedValue(new Error('FORBIDDEN'));
    render(<AdminPlatformFeesPage />);
    await waitFor(() => expect(screen.getByText('Cette page est réservée aux administrateurs du club.')).toBeInTheDocument());
  });
});
