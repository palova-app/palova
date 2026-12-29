import { act, fireEvent, render, screen } from '@testing-library/react';
import { CounterSearch, CounterSearchDialog } from '@/components/admin/CounterSearch';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { api, CounterSearchResults } from '@/lib/api';

jest.mock('@/lib/api', () => ({ api: { adminCounterSearch: jest.fn() } }));
jest.mock('@/lib/hooks/useIsDesktop', () => ({ useIsDesktop: () => true }));
const search = jest.mocked(api.adminCounterSearch);
const empty: CounterSearchResults = { members: [], reservations: [], moreMembers: false, moreReservations: false, timezone: 'Europe/Paris' };
const member = { userId: 'member1', firstName: 'Émil', lastName: 'Martin', phone: '06 12 34 56 78', membershipNo: '123', status: 'ACTIVE' };
const mount = () => render(<ThemeProvider><CounterSearchDialog clubId="a" token="t" onClose={jest.fn()} /></ThemeProvider>);
const typeQuery = async (query: string) => {
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: query } });
  await act(async () => { await jest.advanceTimersByTimeAsync(260); });
};
beforeEach(() => { jest.useFakeTimers(); search.mockReset(); search.mockResolvedValue(empty); });
afterEach(() => { jest.useRealTimers(); });

it('opens with Ctrl+K and closes with Escape', async () => {
  render(<ThemeProvider><CounterSearch clubId="a" token="t" /></ThemeProvider>);
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  expect(screen.getByRole('dialog', { name: 'Recherche au comptoir' })).toBeInTheDocument();
  await act(async () => { await jest.advanceTimersByTimeAsync(20); });
  expect(screen.getByRole('searchbox')).toHaveFocus();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('waits for two characters and debounces changes', async () => {
  mount(); await typeQuery('m'); expect(search).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ma' } });
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'martin' } });
  await act(async () => { await jest.advanceTimersByTimeAsync(260); });
  expect(search).toHaveBeenCalledTimes(1);
  expect(search).toHaveBeenCalledWith('a', 'martin', 't', expect.any(AbortSignal));
});

it('keeps a failed search distinct from no results and offers retry', async () => {
  search.mockRejectedValueOnce(new Error('Failed to fetch'));
  mount(); await typeQuery('martin');
  expect(screen.getByRole('alert')).toBeInTheDocument();
  expect(screen.queryByText(/Aucun résultat/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
  await act(async () => { await jest.advanceTimersByTimeAsync(260); });
  expect(screen.getByText(/Aucun résultat dans ce club/)).toBeInTheDocument();
});

it('ignores a late response from an older query', async () => {
  let resolve!: (result: CounterSearchResults) => void;
  search.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  mount(); await typeQuery('martin');
  await typeQuery('durand');
  await act(async () => { resolve({ ...empty, members: [member] }); });
  expect(screen.queryByText('Émil Martin')).not.toBeInTheDocument();
  expect(screen.getByText(/Aucun résultat/)).toBeInTheDocument();
});

it('links to the member and the exact booking on its local date', async () => {
  search.mockResolvedValue({ ...empty, members: [member], reservations: [{ id: 'reservation1', title: null, firstName: 'Émil', lastName: 'Martin', startTime: '2026-07-10T22:30:00Z', endTime: '2026-07-10T23:30:00Z', date: '2026-07-11', status: 'CONFIRMED', resourceName: 'Terrain 2' }], moreMembers: true });
  mount(); await typeQuery('martin');
  expect(screen.getByRole('link', { name: /Adhérent 123/ })).toHaveAttribute('href', '/admin/members/member1');
  expect(screen.getByRole('link', { name: /Terrain 2/ })).toHaveAttribute('href', '/admin/encaissement?periode=jour&date=2026-07-11&reservation=reservation1');
  expect(screen.getByText(/D’autres membres correspondent/)).toBeInTheDocument();
});
