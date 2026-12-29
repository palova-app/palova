import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import BookingModal from '../../../components/booking/BookingModal';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { api, TimeSlot } from '../../../lib/api';

// Tennis, badminton, pickleball : le joueur choisit simple ou double en réservant.
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => ({ slug: 'club-demo', club: null, loading: false }) }));
jest.mock('../../../lib/api', () => ({
  api: {
    holdSlot:           jest.fn(),
    confirmReservation: jest.fn(),
    cancelReservation:  jest.fn(),
    applyHoldSetup:     jest.fn().mockResolvedValue({ id: 'res-1', status: 'PENDING' }),
    searchClubMembers:  jest.fn(),
    listClubFriends:    jest.fn().mockResolvedValue([]),
    getMyReservations:  jest.fn().mockResolvedValue([]),
    getMyRating:        jest.fn().mockResolvedValue(null),
    getMyProfile:       jest.fn().mockResolvedValue({ id: 'user-1', firstName: 'Alice', lastName: 'Org', avatarUrl: null }),
    getClubPage:        jest.fn().mockResolvedValue({}),
    updateMyProfile:    jest.fn().mockResolvedValue({}),
    setMyReservationSlot: jest.fn().mockResolvedValue({ id: 'res-1' }),
  },
  assetUrl: (u: string | null) => u,
}));

const slot: TimeSlot = { startTime: '2025-06-15T06:00:00.000Z', endTime: '2025-06-15T07:00:00.000Z', available: true, price: '45', offPeak: false };

function renderModal(overrides: Partial<React.ComponentProps<typeof BookingModal>> = {}) {
  return render(
    <ThemeProvider>
      <BookingModal slot={slot} resourceId="sim-1" price="45" duration={60} token="jwt"
        slug="club-demo" maxPlayers={4} format="double" stripeActive
        onClose={jest.fn()} onConfirmed={jest.fn()} {...overrides} />
    </ThemeProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  (api.holdSlot as jest.Mock).mockResolvedValue({ id: 'res-1', status: 'PENDING', totalPrice: '45' });
});

describe('BookingModal — simple ou double', () => {
  it('au tennis : Simple coché par défaut, Double fait passer la part de 5 € à 2,50 € et part au serveur', async () => {
    (api.holdSlot as jest.Mock).mockResolvedValue({ id: 'res-1', status: 'PENDING', totalPrice: '10' });
    renderModal({ sportKey: 'tennis', format: undefined, maxPlayers: 2, price: '10', slot: { ...slot, price: '10' }, resourceName: 'Court 1' });
    await screen.findByText(/Créneau bloqué/);
    const simple = screen.getByRole('button', { name: 'Simple · 2 joueurs' });
    const double = screen.getByRole('button', { name: 'Double · 4 joueurs' });
    expect(simple).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/≈ 5 € \/ pers · 2 j\./)).toBeInTheDocument();
    fireEvent.click(double);
    expect(double).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/≈ 2[,.]50? € \/ pers · 4 j\./)).toBeInTheDocument();
    await waitFor(() => expect(api.applyHoldSetup).toHaveBeenCalledWith('res-1', 'jwt', { playFormat: 'DOUBLE' }));
  });

  it('au pickleball : Double par défaut', async () => {
    renderModal({ sportKey: 'pickleball', format: undefined, resourceName: 'Court 1' });
    await screen.findByText(/Créneau bloqué/);
    expect(screen.getByRole('button', { name: 'Double · 4 joueurs' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('au padel et au squash : aucun choix', async () => {
    renderModal({ sportKey: 'padel', resourceName: 'Terrain 1' });
    await screen.findByText(/Créneau bloqué/);
    expect(screen.queryByRole('group', { name: 'Simple ou double' })).toBeNull();
  });

  it('sur un court déclaré « single » : aucun choix', async () => {
    renderModal({ sportKey: 'tennis', format: 'single', resourceName: 'Court 1' });
    await screen.findByText(/Créneau bloqué/);
    expect(screen.queryByRole('group', { name: 'Simple ou double' })).toBeNull();
  });
});
