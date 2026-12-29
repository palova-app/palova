import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MatchesPanel } from '../../../components/admin/moderation/MatchesPanel';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

const getClubMatches = jest.fn();
const voidClubMatch = jest.fn();
jest.mock('../../../lib/api', () => ({
  __esModule: true,
  assetUrl: (u: string | null) => u,
  api: {
    getClubMatches: (...a: unknown[]) => getClubMatches(...a),
    voidClubMatch: (...a: unknown[]) => voidClubMatch(...a),
    getMatchComments: jest.fn().mockResolvedValue({ status: 'DISPUTED', comments: [] }),
    postMatchComment: jest.fn().mockResolvedValue({ ok: true }),
  },
}));
jest.mock('../../../lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 'tok', ready: true }) }));
jest.mock('../../../lib/club/ClubProvider', () => ({ useClub: () => ({ club: { id: 'c1', name: 'Demo', slug: 'demo' } }) }));

// Plus de file « Litiges » (2026-09-22) : le panneau ne montre que les matchs confirmés.
function renderPage() {
  return render(<ThemeProvider><MatchesPanel /></ThemeProvider>);
}

beforeEach(() => {
  jest.clearAllMocks();
  voidClubMatch.mockResolvedValue({ ok: true });
});

it('ne charge que les matchs confirmés', async () => {
  getClubMatches.mockResolvedValue([]);
  renderPage();
  expect(await screen.findByText('Aucun match confirmé.')).toBeInTheDocument();
  expect(getClubMatches).toHaveBeenCalledWith('c1', 'CONFIRMED', 'tok');
  expect(screen.queryByText(/litige/i)).toBeNull();
});

it('charge les confirmés et permet d annuler avec motif', async () => {
  voidClubMatch.mockResolvedValue({ ok: true });
  getClubMatches.mockImplementation((_c: string, status: string) =>
    Promise.resolve(status === 'CONFIRMED'
      ? [{ id: 'm9', status: 'CONFIRMED', sets: [[6, 1]], playedAt: '2026-06-09T10:00:00Z', winningTeam: 1, confirmDeadline: '',
          players: [
            { userId: 'u1', team: 1, confirmation: 'CONFIRMED', user: { firstName: 'Alice', lastName: 'A' } },
            { userId: 'u3', team: 2, confirmation: 'CONFIRMED', user: { firstName: 'Carl', lastName: 'C' } },
          ] }]
      : []));
  renderPage();
  expect(await screen.findByText('6-1')).toBeInTheDocument();
  // ouvrir le dialogue (bouton de la carte)
  fireEvent.click(screen.getByRole('button', { name: 'Annuler le match' }));
  // saisir un motif
  fireEvent.change(screen.getByPlaceholderText(/motif/i), { target: { value: 'score truqué' } });
  // confirmer : il y a maintenant 2 boutons « Annuler le match » (carte + dialogue) → prendre le dernier (dialogue)
  const confirmButtons = screen.getAllByRole('button', { name: 'Annuler le match' });
  fireEvent.click(confirmButtons[confirmButtons.length - 1]);
  await waitFor(() => expect(voidClubMatch).toHaveBeenCalledWith('c1', 'm9', { reason: 'score truqué' }, 'tok'));
});

