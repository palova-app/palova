import { render, screen, fireEvent } from '@testing-library/react';
import BookingModal from '../../../components/booking/BookingModal';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { api, TimeSlot } from '../../../lib/api';

// Réserver un sport LOUÉ EN ENTIER (simulateur de golf) : celui qui réserve paie tout.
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

describe('BookingModal — sport loué en entier', () => {
  it('aucun prix par personne, aucun choix « ma part », aucun « Double »', async () => {
    renderModal({ sportKey: 'golf-sim', soldWhole: true, resourceName: 'Simulateur 1' });
    await screen.findByText(/Créneau bloqué/);
    fireEvent.click(screen.getByRole('button', { name: /Payer en ligne/ }));
    expect(screen.queryByText(/\/ pers/)).toBeNull();
    expect(screen.queryByText(/Votre part/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Ma part/ })).toBeNull();
    expect(screen.queryByText('Double')).toBeNull();
    expect(screen.getAllByText(/45/).length).toBeGreaterThan(0);
  });

  it('sport partagé : garde le prix par personne (non-régression)', async () => {
    renderModal({ sportKey: 'padel', resourceName: 'Terrain 1' });
    await screen.findByText(/Créneau bloqué/);
    expect(screen.getByText(/\/ pers/)).toBeInTheDocument();
  });
});
