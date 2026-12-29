import { SESSION_EVENT } from '../session/session';

export const AGENDA_UPDATED_EVENT = 'palova:agenda-updated';
const TTL_MS = 15_000;
const paths = ['/api/me/reservations', '/api/me/tournaments', '/api/me/events', '/api/me/lessons'];
type Entry = { promise: Promise<unknown>; expires: number };
const entries = new Map<string, Entry>();
let listening = false;
let sessionVersion = 0;

function resetSession() {
  sessionVersion += 1;
  entries.clear();
  window.dispatchEvent(new Event(AGENDA_UPDATED_EVENT));
}

function listen() {
  if (listening) return;
  listening = true;
  window.addEventListener(SESSION_EVENT, resetSession);
  // A different tab can change the HttpOnly session without notifying this tab.
  window.addEventListener('focus', resetSession);
}

/** Browser memory only: never share private responses between server requests. */
export function agendaRequest<T>(path: string, token: string | undefined, load: () => Promise<T>): Promise<T> {
  if (typeof window === 'undefined' || !token || !paths.includes(path)) return load();
  listen();
  const key = JSON.stringify([token, path]);
  const cached = entries.get(key);
  if (cached && cached.expires > Date.now()) return cached.promise as Promise<T>;
  const version = sessionVersion;
  const entry: Entry = { promise: Promise.resolve(), expires: Infinity };
  entry.promise = load().then(value => {
    if (version !== sessionVersion) throw new Error('Session changed while loading agenda');
    // A mutation may have invalidated this pending read: deliver the fresh result instead.
    if (entries.get(key) !== entry) return agendaRequest(path, token, load);
    entry.expires = Date.now() + TTL_MS;
    return value;
  }).catch(error => {
    if (entries.get(key) === entry) entries.delete(key);
    throw error;
  });
  entries.set(key, entry);
  return entry.promise as Promise<T>;
}

/** Invalidate only the affected list; notification/chat writes do not reload the agenda. */
export function agendaMutation(path: string) {
  if (typeof window === 'undefined' || /\/(?:chat|group-chat)(?:\/|$)/.test(path)) return;
  const kinds = new Set<string>();
  if (/\/(?:reservations|open-matches)(?:\/|$)/.test(path)) kinds.add('/api/me/reservations');
  if (/\/tournaments(?:\/|$)/.test(path)) kinds.add('/api/me/tournaments');
  if (/\/events(?:\/|$)/.test(path)) kinds.add('/api/me/events');
  if (/\/lessons(?:\/|$)/.test(path)) kinds.add('/api/me/lessons');
  if (!kinds.size) return;
  for (const key of entries.keys()) {
    const [, resource] = JSON.parse(key) as [string, string];
    if (kinds.has(resource)) entries.delete(key);
  }
  window.dispatchEvent(new Event(AGENDA_UPDATED_EVENT));
}
