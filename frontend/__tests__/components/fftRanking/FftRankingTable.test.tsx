import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { FftRankingTable } from '../../../components/fftRanking/FftRankingTable';
import { fftTrendPoints } from '../../../lib/tournament/fftRanking';

const getFftRankingList = jest.fn(), getMyFftRanking = jest.fn(), getMyProfile = jest.fn();
jest.mock('../../../lib/api', () => ({ api: {
  getFftRankingList: (...a: unknown[]) => getFftRankingList(...a),
  getMyFftRanking: (...a: unknown[]) => getMyFftRanking(...a),
  getMyProfile: (...a: unknown[]) => getMyProfile(...a),
} }));

const row = (over: object = {}) => ({ rank: 7982, lastName: 'MARTIN', firstName: 'Paul', league: 'OCCITANIE', evolution: '+31', tournaments: 30, history: [{ month: '2026-10', rank: 8013 }, { month: '2026-11', rank: 7982 }], ...over });
const list = (over: object = {}) => ({ month: '2026-11', months: ['2026-11', '2026-10'], leagues: ['BRETAGNE', 'OCCITANIE'], total: 120, page: 1, pageSize: 50, rows: [row(), row({ rank: 8000, lastName: 'DURAND', history: [] })], ...over });

beforeEach(() => {
  jest.clearAllMocks();
  getMyProfile.mockResolvedValue({ sex: 'MALE' });
  getMyFftRanking.mockResolvedValue({ ranking: null, state: { kind: 'LINKED', confirmedBy: 'PLAYER', entry: row() } });
  getFftRankingList.mockResolvedValue(list());
});
const mount = () => render(<ThemeProvider><FftRankingTable token="tok" /></ThemeProvider>);

it('montre le rang, la courbe, et repère le joueur connecté', async () => {
  mount();
  const mine = (await screen.findByText(/· vous/)).closest('tr')!;
  expect(within(mine).getByText(/Paul MARTIN/)).toBeInTheDocument();
  expect(within(mine).getByRole('img').getAttribute('aria-label')).toMatch(/octobre 2026.*novembre 2026/);
  expect(screen.getAllByText(/· vous/)).toHaveLength(1);
  expect(screen.queryByText(/points/i)).toBeNull();
});
it('ajoute le club et les points seulement quand la source les donne', async () => {
  getFftRankingList.mockResolvedValue(list({ rows: [row({ club: 'Padel Club', points: 1220 })] }));
  mount();
  expect(await screen.findByText(/Padel Club/)).toBeInTheDocument();
  expect(screen.getByText(/1\s220/)).toBeInTheDocument();
  expect(screen.getByText('▲ +31')).toBeInTheDocument();
});
it('ouvre la liste du joueur : une joueuse arrive chez les femmes', async () => {
  getMyProfile.mockResolvedValue({ sex: 'FEMALE' });
  mount();
  await waitFor(() => expect(getFftRankingList).toHaveBeenCalledWith(expect.objectContaining({ sex: 'FEMALE' }), 'tok'));
  expect(getFftRankingList).toHaveBeenCalledTimes(1);
});
it('page suivante, puis un filtre ramène à la première', async () => {
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Suivants' }));
  await waitFor(() => expect(getFftRankingList).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }), 'tok'));
  fireEvent.change(screen.getByLabelText('Ligue'), { target: { value: 'BRETAGNE' } });
  await waitFor(() => expect(getFftRankingList).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, league: 'BRETAGNE' }), 'tok'));
});
it('« Voir ma place » cherche le nom du joueur', async () => {
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Voir ma place' }));
  await waitFor(() => expect(getFftRankingList).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'MARTIN Paul' }), 'tok'));
});
it('dit quand rien n’est chargé, et quand ça ne répond pas', async () => {
  getFftRankingList.mockResolvedValueOnce(list({ month: null, months: [], rows: [], total: 0 }));
  const { unmount } = mount();
  expect(await screen.findByText(/pas encore disponible/)).toBeInTheDocument();
  unmount();
  getFftRankingList.mockRejectedValueOnce(new Error('x'));
  mount();
  expect(await screen.findByText(/ne répond pas/)).toBeInTheDocument();
});
it('la courbe monte quand le rang diminue', () => {
  expect(fftTrendPoints([100, 50], 10, 20)).toEqual([[0, 20], [10, 0]]);
  expect(fftTrendPoints([5], 10, 20)).toEqual([]);
});
