import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import BookingModal from '../../../components/booking/BookingModal';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { api, TimeSlot, MemberPackage } from '../../../lib/api';

let mockClub: { levelSystemEnabled?: boolean } | null = null;
jest.mock('../../../lib/club/ClubProvider', () => ({
  useClub: () => ({ slug: 'club-demo', club: mockClub, loading: false }),
}));

jest.mock('../../../lib/api', () => ({
  api: {
    holdSlot:           jest.fn(),
    confirmReservation: jest.fn(),
    cancelReservation:  jest.fn(),
    applyHoldSetup:     jest.fn().mockResolvedValue({ id: 'res-1', status: 'PENDING' }),
    searchClubMembers:  jest.fn(),
    getMyReservations:  jest.fn().mockResolvedValue([]),
    getMyRating:        jest.fn().mockResolvedValue(null),
    getClubPage:        jest.fn().mockResolvedValue({}),
  },
  assetUrl: (u: string | null) => u,
}));

const mockSlot: TimeSlot = {
  startTime: '2026-06-15T06:00:00.000Z',
  endTime:   '2026-06-15T07:00:00.000Z',
  available: true,
  price: '25',
  offPeak: false,
};

const pkg: MemberPackage = {
  id: 'pkg-1', kind: 'ENTRIES', creditsTotal: 10, creditsRemaining: 7,
  amountTotal: null, amountRemaining: null, purchasedAt: '2026-06-01T00:00:00Z',
  expiresAt: null, template: { name: '10 entrées', sportKeys: [] },
};

// ⚠️ 2026-08-12 : `canCover` compare désormais à la PART (6,25 € — 25 € ÷ 4, capacité par défaut
// sans sportKey/format), plus au total. Un solde de 10 € COUVRIRAIT la part — pour rester
// « insuffisant », il doit rester sous 6,25 €.
const poorWallet: MemberPackage = {
  id: 'w-1', kind: 'WALLET', creditsTotal: null, creditsRemaining: null,
  amountTotal: '5.00', amountRemaining: '5.00', purchasedAt: '2026-06-01T00:00:00Z',
  expiresAt: null, template: { name: 'Porte-monnaie', sportKeys: [] },
};

function renderWithPackages(packages: MemberPackage[]) {
  render(
    <ThemeProvider>
      <BookingModal
        slot={mockSlot}
        resourceId="court-1"
        price="25"
        duration={60}
        token="jwt-token"
        packages={packages}
        onClose={jest.fn()}
        onConfirmed={jest.fn()}
      />
    </ThemeProvider>,
  );
}

describe('BookingModal — paiement par carnet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockClub = null;
    localStorage.clear();
    (api.holdSlot as jest.Mock).mockResolvedValue({ id: 'res-1', status: 'PENDING', totalPrice: '25' });
    (api.confirmReservation as jest.Mock).mockResolvedValue({ id: 'res-1', status: 'CONFIRMED' });
    (api.cancelReservation as jest.Mock).mockResolvedValue({ id: 'res-1', status: 'CANCELLED' });
    (api.applyHoldSetup as jest.Mock).mockResolvedValue({ id: 'res-1', status: 'PENDING' });
  });

  it('propose le carnet en phase held et confirme avec paymentSource', async () => {
    renderWithPackages([pkg]);

    // Le carnet couvrant est pré-choisi par défaut (défaut intelligent) → CTA « mon solde » d'emblée.
    fireEvent.click(await screen.findByRole('button', { name: /Confirmer avec mon solde/ }));

    await waitFor(() => {
      // scope: 'share' est désormais explicite — c'est le défaut serveur, mais BookingModal
      // ne s'appuie plus sur un défaut implicite depuis que le porte-monnaie peut aussi
      // régler « toute la partie ».
      expect(api.confirmReservation).toHaveBeenCalledWith('res-1', 'jwt-token', { paymentSource: { packageId: 'pkg-1', scope: 'share' } });
    });
  });

  it('confirme sans paymentSource si « Régler au club » reste sélectionné', async () => {
    renderWithPackages([pkg]);

    // Le carnet est pré-choisi ; on déplie (« changer ») pour repasser sur « Régler au club ».
    await screen.findByText(/Créneau bloqué/);
    fireEvent.click(screen.getByRole('button', { name: /changer/ }));
    fireEvent.click(screen.getByRole('button', { name: /Régler au club/ }));
    fireEvent.click(screen.getByRole('button', { name: /Confirmer la réservation/ }));

    await waitFor(() => {
      expect(api.confirmReservation).toHaveBeenCalledWith('res-1', 'jwt-token', undefined);
    });
  });

  it('solde insuffisant : reste en held, message affiché, retombe sur « Régler au club »', async () => {
    (api.confirmReservation as jest.Mock).mockRejectedValueOnce(new Error('INSUFFICIENT_BALANCE'));
    renderWithPackages([pkg]);

    // Le carnet couvrant est pré-choisi → confirmation directe avec « mon solde ».
    fireEvent.click(await screen.findByRole('button', { name: /Confirmer avec mon solde/ }));

    expect(await screen.findByText(/Solde insuffisant/)).toBeInTheDocument();
    // toujours en phase held : le bouton de confirmation standard est revenu
    expect(screen.getByRole('button', { name: /Confirmer la réservation/ })).toBeInTheDocument();
  });

  it('affiche le solde restant projeté à la sélection du carnet', async () => {
    renderWithPackages([pkg]);
    // Le carnet couvrant est pré-choisi → la ligne repliée montre déjà le restant projeté.
    await screen.findByText(/Créneau bloqué/);
    expect(screen.getByText(/il restera 6 entrées/)).toBeInTheDocument();
  });

  it('porte-monnaie insuffisant : puce désactivée + mention « solde insuffisant »', async () => {
    renderWithPackages([poorWallet]);
    // Le porte-monnaie ne couvre pas → défaut « Régler au club » ; on déplie pour voir la puce.
    await screen.findByText(/Créneau bloqué/);
    fireEvent.click(screen.getByRole('button', { name: /changer/ }));
    expect(screen.getByRole('button', { name: /Porte-monnaie/ })).toBeDisabled();
    expect(screen.getByText(/solde insuffisant/)).toBeInTheDocument();
  });

  // ⚠️ Terrain 40 €, padel double (capacité 4) ⇒ part 10 €. Fixtures dédiées à ce lot pour
  // coller aux montants illustrés dans la spec/le plan (12 €, 80 € — comparés à 10 € la part).
  const bigSlot: TimeSlot = { ...mockSlot, price: '40' };
  function renderModal(opts: { packages: MemberPackage[]; stripeActive?: boolean }) {
    render(
      <ThemeProvider>
        <BookingModal
          slot={bigSlot}
          resourceId="court-1"
          price="40"
          duration={90}
          token="jwt-token"
          sportKey="padel"
          format="double"
          packages={opts.packages}
          stripeActive={opts.stripeActive}
          onClose={jest.fn()}
          onConfirmed={jest.fn()}
        />
      </ThemeProvider>,
    );
  }
  const walletOf = (id: string, amountRemaining: string): MemberPackage => ({
    id, kind: 'WALLET', creditsTotal: null, creditsRemaining: null,
    amountTotal: amountRemaining, amountRemaining, purchasedAt: '2026-06-01T00:00:00Z',
    expiresAt: null, template: { name: 'Porte-monnaie', sportKeys: [] },
  });
  const carnetOf = (id: string, creditsRemaining: number): MemberPackage => ({
    id, kind: 'ENTRIES', creditsTotal: 10, creditsRemaining,
    amountTotal: null, amountRemaining: null, purchasedAt: '2026-06-01T00:00:00Z',
    expiresAt: null, template: { name: 'Carnet 10', sportKeys: [] },
  });

  describe('porte-monnaie/carnet — reglent la part, choix « toute la partie » (2026-08-12)', () => {
    it('la pastille de porte-monnaie annonce la PART, pas le total', async () => {
      renderModal({ packages: [walletOf('p1', '12.00')] });
      await screen.findByText(/Créneau bloqué/);
      fireEvent.click(screen.getByRole('button', { name: /changer/i }));
      // Un solde de 12 € couvre la part de 10 € : la pastille ne doit PAS être « solde insuffisant ».
      expect(screen.queryByText(/solde insuffisant/i)).not.toBeInTheDocument();
    });

    it('le choix part / toute la partie est offert au porte-monnaie', async () => {
      renderModal({ packages: [walletOf('p1', '80.00')] });
      await screen.findByText(/Créneau bloqué/);
      fireEvent.click(screen.getByRole('button', { name: /changer/i }));
      fireEvent.click(screen.getByRole('button', { name: /Porte-monnaie/ }));
      expect(screen.getByRole('button', { name: /Ma part/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Toute la partie/ })).toBeInTheDocument();
    });

    it('un CARNET ne propose PAS « toute la partie » — une entrée ne se coupe pas en quatre', async () => {
      renderModal({ packages: [carnetOf('p1', 8)] });
      fireEvent.click(await screen.findByRole('button', { name: /changer/i }));
      fireEvent.click(screen.getByRole('button', { name: /Carnet/ }));
      expect(screen.queryByRole('button', { name: /Toute la partie/ })).not.toBeInTheDocument();
    });

    it('envoie scope: full quand « toute la partie » est choisi', async () => {
      const confirmReservation = api.confirmReservation as jest.Mock;
      renderModal({ packages: [walletOf('p1', '80.00')] });
      fireEvent.click(await screen.findByRole('button', { name: /changer/i }));
      fireEvent.click(screen.getByRole('button', { name: /Porte-monnaie/ }));
      fireEvent.click(screen.getByRole('button', { name: /Toute la partie/ }));
      fireEvent.click(screen.getByRole('button', { name: /Confirmer/ }));
      await waitFor(() => expect(confirmReservation).toHaveBeenCalledWith(
        expect.any(String), expect.any(String),
        expect.objectContaining({ paymentSource: { packageId: 'p1', scope: 'full' } }),
      ));
    });

    it("« toute la partie » choisi pour la CB ne contamine pas le porte-monnaie choisi ensuite (trouvé en revue)", async () => {
      // ⚠️ payWholeMatch est un SEUL booléen partagé entre l'avenue CB et l'avenue
      // porte-monnaie. Sans reset au changement d'avenue, choisir « Toute la partie » pour la
      // CB puis basculer sur le porte-monnaie faisait consommer le solde en ENTIER (scope
      // 'full') sans que l'utilisateur ait jamais choisi « Toute la partie » pour LUI.
      const confirmReservation = api.confirmReservation as jest.Mock;
      renderModal({ packages: [walletOf('p1', '80.00')], stripeActive: true });
      // Avec le paiement en ligne disponible, les avenues s'affichent directement (pas de
      // ligne repliée « … · changer »).
      fireEvent.click(await screen.findByRole('button', { name: /Payer en ligne/ }));
      fireEvent.click(screen.getByRole('button', { name: /Toute la partie/ }));
      fireEvent.click(screen.getByRole('button', { name: /Porte-monnaie/ }));
      fireEvent.click(screen.getByRole('button', { name: /Confirmer/ }));
      await waitFor(() => expect(confirmReservation).toHaveBeenCalledWith(
        expect.any(String), expect.any(String),
        expect.objectContaining({ paymentSource: { packageId: 'p1', scope: 'share' } }),
      ));
    });
  });

  it('confirme avec un carnet → onConfirmed reçoit le résumé du solde restant', async () => {
    const onConfirmed = jest.fn();
    render(
      <ThemeProvider>
        <BookingModal slot={mockSlot} resourceId="court-1" price="25" duration={60}
          token="jwt-token" packages={[pkg]} onClose={jest.fn()} onConfirmed={onConfirmed} />
      </ThemeProvider>,
    );
    // Le carnet couvrant est pré-choisi par défaut → confirmation directe avec « mon solde ».
    fireEvent.click(await screen.findByRole('button', { name: /Confirmer avec mon solde/ }));
    // L'écran de succès s'affiche ; onConfirmed (avec le résumé du solde) n'est émis qu'au « Terminé ».
    fireEvent.click(await screen.findByRole('button', { name: /Terminé/ }));
    await waitFor(() => {
      expect(onConfirmed).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'res-1' }),
        { label: 'Payé avec votre carnet · 6 entrées restantes' },
      );
    });
  });
});
