import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';
import { RankCourt } from '../../../components/playerRank/RankCourt';
import type { ClubDetail } from '../../../lib/api';

const getMyPadel = jest.fn(), getMyFftSheet = jest.fn(), getMyRating = jest.fn(), getClubLeaderboard = jest.fn();
jest.mock('../../../lib/api', () => ({ api: {
  getMyFftSheet: (...a: unknown[]) => getMyFftSheet(...a), getMyPadel: (...a: unknown[]) => getMyPadel(...a), getMyRating: (...a: unknown[]) => getMyRating(...a),
  getClubLeaderboard: (...a: unknown[]) => getClubLeaderboard(...a),
} }));

const club = { slug: 'arena', name: 'Arena', clubSports: [{ sport: { key: 'padel', name: 'Padel' } }] } as unknown as ClubDetail;
const me = { optedIn: true, ranked: true, rank: 4, matchesToGo: 0 };
const padel = (ranks: object[], licensed = true) => ({ current: { month: '2026-12' }, ranks, licensed });
const two = [{ month: '2026-11', rank: 8013 }, { month: '2026-12', rank: 7982 }];
beforeEach(() => {
  jest.clearAllMocks();
  getMyFftSheet.mockResolvedValue({ sheet: null });
  getMyPadel.mockResolvedValue(padel(two));
  getMyRating.mockResolvedValue({ level: 5.2, tier: 'Intermédiaire' });
  getClubLeaderboard.mockResolvedValue({ me, entries: Array(11).fill({}) });
});
const mount = (props: object = {}) => render(<ThemeProvider><RankCourt token="tok" club={club} {...props} /></ThemeProvider>);
const level = () => screen.queryByRole('link', { name: /Niveau Palova/ });
const fft = () => screen.queryByRole('link', { name: /Rang FFT/ });

it('réunit le niveau et sa place au club, le rang FFT et sa progression', async () => {
  mount();
  expect(await screen.findByText(/31 places gagnées/)).toBeInTheDocument();
  expect(await screen.findByText('4e sur 11 au classement du club')).toBeInTheDocument();
  expect(level()).toHaveTextContent('5,2Intermédiaire');
  expect(level()).toHaveAttribute('href', '/me/niveau');
  expect(fft()).toHaveAttribute('href', '/me/niveau?cote=fft');
});
it('sans licence : le niveau seul ; `full` garde le côté FFT', async () => {
  getMyPadel.mockResolvedValue(padel([], false));
  const { unmount } = mount();
  expect(await screen.findByText('4e sur 11 au classement du club')).toBeInTheDocument();
  expect(fft()).toBeNull();
  unmount();
  mount({ full: true });
  expect(await screen.findByText('À saisir')).toBeInTheDocument();
});
it('classement coupé par le club : le rang FFT seul, et rien sans licence', async () => {
  const { unmount } = mount({ level: false });
  await waitFor(() => expect(fft()).not.toBeNull());
  expect(level()).toBeNull();
  expect(getClubLeaderboard).not.toHaveBeenCalled();
  unmount();
  getMyPadel.mockResolvedValue(padel([], false));
  mount({ club: { ...club, levelSystemEnabled: false } });
  await waitFor(() => expect(getMyPadel).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole('link')).toBeNull();
});
it('signale un nouveau classement', async () => {
  getMyPadel.mockResolvedValue(padel([two[0]]));
  mount();
  expect(await screen.findByText(/décembre 2026 est sorti/)).toBeInTheDocument();
});
it('sur palova.fr, le niveau mène à mes statistiques', async () => {
  mount({ club: null });
  expect(await screen.findByText('Voir mes statistiques')).toBeInTheDocument();
  expect(level()).toHaveAttribute('href', '/me/niveau');
});
it('en panne, le lien reste', async () => {
  for (const f of [getMyPadel, getMyRating, getClubLeaderboard]) f.mockRejectedValue(new Error('x'));
  mount();
  expect(await screen.findByText('À découvrir')).toBeInTheDocument();
  expect(level()).toHaveAttribute('href', '/me/niveau');
});
it('sans niveau, mène à l’évaluation', async () => {
  getMyRating.mockResolvedValue({ level: null, tier: '' });
  mount();
  expect(await screen.findByText('Évaluez votre niveau')).toBeInTheDocument();
  expect(level()).toHaveAttribute('href', '/me/niveau');
});
it('rang trouvé dans le classement chargé : plus « déclaré »', async () => {
  getMyPadel.mockResolvedValue(padel([], false));
  getMyFftSheet.mockResolvedValue({ sheet: { month: '2026-12', rank: 7982, total: 166515, history: [{ month: '2026-12', rank: 7982 }] } });
  mount();
  expect(await screen.findByText(/166\s515 classés en France/)).toBeInTheDocument();
  expect(screen.getByText('Rang FFT')).toBeInTheDocument();
  expect(screen.queryByText(/déclaré/i)).toBeNull();
});
it('sur la page Niveau, change de côté sans quitter la page', async () => {
  const onSide = jest.fn();
  mount({ onSide, full: true });
  fireEvent.click(await screen.findByRole('link', { name: /Rang FFT/ }));
  expect(onSide).toHaveBeenCalledWith('fft');
});
