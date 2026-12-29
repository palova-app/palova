import { act, renderHook } from '@testing-library/react';
import { useClubDay } from '../lib/useClubDay';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it.each([
  ['2026-07-01T22:30:00Z', 'Europe/Paris', '2026-07-02'],
  ['2026-12-01T23:30:00Z', 'Europe/Paris', '2026-12-02'],
  ['2026-10-25T00:30:00Z', 'Europe/Paris', '2026-10-25'],
  ['2026-10-25T01:30:00Z', 'Europe/Paris', '2026-10-25'],
  ['2026-10-17T02:00:00Z', 'America/Guadeloupe', '2026-10-16'],
])('le jour à %s dans %s est %s', (instant, timezone, expected) => {
  jest.setSystemTime(new Date(instant));
  const { result } = renderHook(() => useClubDay(timezone));
  expect(result.current).toBe(expected);
});

it('rafraîchit au retour sur un onglet resté en veille', () => {
  jest.setSystemTime(new Date('2026-10-17T12:00:00Z'));
  const { result } = renderHook(() => useClubDay('Europe/Paris'));
  jest.setSystemTime(new Date('2026-10-18T12:00:00Z'));
  act(() => { window.dispatchEvent(new Event('focus')); });
  expect(result.current).toBe('2026-10-18');
});
