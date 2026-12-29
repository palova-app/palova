import { api } from '@/lib/api';
import { SESSION_EVENT } from '@/lib/session/session';
import { SESSION_MARKER } from '@/lib/session/sessionMarker';

const reads = () => Promise.all([
  api.getMyReservations(SESSION_MARKER), api.getMyTournaments(SESSION_MARKER),
  api.getMyEvents(SESSION_MARKER), api.getMyLessons(SESSION_MARKER),
]);
const response = (body: unknown = []) => ({ ok: true, json: async () => body });
let fetchMock: jest.Mock;
beforeEach(() => {
  window.dispatchEvent(new Event(SESSION_EVENT));
  fetchMock = jest.fn().mockResolvedValue(response());
  global.fetch = fetchMock;
});
afterEach(() => jest.restoreAllMocks());

it('shares four concurrent menu/page requests, then reuses them during navigation', async () => {
  await Promise.all([reads(), reads()]);
  await reads();
  expect(fetchMock).toHaveBeenCalledTimes(4);
});

it('expires completed reads after fifteen seconds', async () => {
  const clock = jest.spyOn(Date, 'now').mockReturnValue(1000);
  await reads();
  clock.mockReturnValue(16001);
  await reads();
  expect(fetchMock).toHaveBeenCalledTimes(8);
});

it('refreshes reservations after cancellation without reloading the other lists', async () => {
  await reads();
  await api.cancelReservation('r1', SESSION_MARKER);
  await reads();
  expect(fetchMock).toHaveBeenCalledTimes(6); // 4 reads + mutation + 1 read
  expect(fetchMock.mock.calls.filter(([url]) => url === '/api/me/reservations')).toHaveLength(2);
});

it('does not invalidate on notification writes or failed mutations', async () => {
  await reads();
  await api.markNotificationRead('n1', SESSION_MARKER);
  fetchMock.mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({ error: 'failed' }) });
  await expect(api.cancelReservation('r1', SESSION_MARKER)).rejects.toThrow('failed');
  await reads();
  expect(fetchMock).toHaveBeenCalledTimes(6);
});

it('retries a failed list instead of caching its error', async () => {
  fetchMock.mockRejectedValueOnce(new Error('network'));
  await expect(api.getMyReservations(SESSION_MARKER)).rejects.toThrow('network');
  await api.getMyReservations(SESSION_MARKER);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('discards cached responses when the HttpOnly session changes with the same marker', async () => {
  await reads();
  window.dispatchEvent(new Event(SESSION_EVENT));
  await reads();
  expect(fetchMock).toHaveBeenCalledTimes(8);
});

it('rejects an old pending session response and preserves the new session cache', async () => {
  let finish!: (value: ReturnType<typeof response>) => void;
  fetchMock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const old = api.getMyReservations(SESSION_MARKER);
  const rejected = expect(old).rejects.toThrow('Session changed');
  window.dispatchEvent(new Event(SESSION_EVENT));
  await api.getMyReservations(SESSION_MARKER);
  finish(response([{ id: 'old-user' }]));
  await rejected;
  await api.getMyReservations(SESSION_MARKER);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('does not let a pending pre-mutation read overwrite the fresh cache', async () => {
  let finish!: (value: ReturnType<typeof response>) => void;
  fetchMock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const old = api.getMyReservations(SESSION_MARKER);
  await api.cancelReservation('r1', SESSION_MARKER);
  await api.getMyReservations(SESSION_MARKER);
  finish(response([{ id: 'cancelled' }]));
  await expect(old).resolves.toEqual([]);
  await expect(api.getMyReservations(SESSION_MARKER)).resolves.toEqual([]);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

it('clears private responses when returning from another tab', async () => {
  await reads();
  window.dispatchEvent(new Event('focus'));
  await reads();
  expect(fetchMock).toHaveBeenCalledTimes(8);
});
