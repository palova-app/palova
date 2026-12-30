import { act, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { DoorCode } from '@/components/reservations/DoorCode';
import { api, DoorAccess } from '@/lib/api';

jest.mock('@/lib/api', () => ({ api: { getReservationAccess: jest.fn() } }));
const get = api.getReservationAccess as jest.Mock;
const base = { from: '2026-07-01T09:45:00Z', to: '2026-07-01T11:40:00Z' };
const ready: DoorAccess = { status: 'READY', code: '4821', ...base };
const preparing: DoorAccess = { status: 'PREPARING', code: null, ...base };

const show = (initial?: DoorAccess | null) => render(
  <ThemeProvider><DoorCode reservationId="r1" token="t" timezone="Europe/Paris" initial={initial} /></ThemeProvider>,
);
const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

beforeEach(() => { jest.useFakeTimers(); get.mockReset(); });
afterEach(() => jest.useRealTimers());

it('affiche le code et ses heures, sans rien redemander', async () => {
  show(ready);
  await wait(20_000);
  expect(screen.getByText('4821')).toBeInTheDocument();
  expect(screen.getByText('Ouvre de 11h45 à 13h40')).toBeInTheDocument();
  expect(get).not.toHaveBeenCalled();
});

it('après la réservation : « en préparation », puis le code arrive tout seul', async () => {
  get.mockResolvedValueOnce({ access: preparing }).mockResolvedValue({ access: ready });
  show();
  await wait(0);
  expect(screen.getByText(/Il arrive dans quelques secondes/)).toBeInTheDocument();
  await wait(5_000);
  expect(screen.getByText('4821')).toBeInTheDocument();
  await wait(60_000);
  expect(get).toHaveBeenCalledTimes(2);
});

it('n\'affiche rien quand le club n\'a pas de code, et ne redemande pas', async () => {
  get.mockResolvedValue({ access: null });
  const { container } = show();
  await wait(60_000);
  expect(container).toHaveTextContent('');
  expect(get).toHaveBeenCalledTimes(1);
});

it('arrête de demander au bout d\'un moment', async () => {
  get.mockResolvedValue({ access: preparing });
  show(preparing);
  for (let i = 0; i < 20; i++) await wait(5_000);
  expect(get).toHaveBeenCalledTimes(8);
});

it('code fixe du club : aucune heure annoncée', () => {
  show({ status: 'READY', code: '4242', from: null, to: null });
  expect(screen.getByText('4242')).toBeInTheDocument();
  expect(screen.queryByText(/Ouvre de/)).not.toBeInTheDocument();
});

it('serrure en panne : dit de contacter le club', () => {
  show({ status: 'UNAVAILABLE', code: null, ...base });
  expect(screen.getByText(/Contactez le club/)).toBeInTheDocument();
});
