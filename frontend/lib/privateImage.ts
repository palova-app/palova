import { SESSION_MARKER } from './session/sessionMarker';

/** New URL bypasses the old one-year immutable cache; the server now replies no-store. */
export function privateImageQuery(token: string | null | undefined): string {
  const query = new URLSearchParams({ v: '2' });
  if (token && token !== SESSION_MARKER) query.set('token', token);
  return '?' + query.toString();
}
