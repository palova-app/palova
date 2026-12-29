// Client HTTP de l'API (fetch, session, URL des fichiers), extrait de `lib/api.ts` le 2026-10-13.
import { expireSession } from '../session/session';
import { SESSION_MARKER } from '../session/sessionMarker';
import { announceDemoReadOnly, DEMO_READ_ONLY_CODE } from '../access/demoReadOnly';
import { agendaRequest, agendaMutation } from '../agenda/agendaRequests';


// Backend ABSOLU : rendu serveur Next (generateMetadata, layout, proxy) et fichiers publics
// (/uploads, cartes OG), que Caddy ne sert pas sur l'hôte du site. Fallback localhost:3001
// uniquement en dev (NEXT_PUBLIC_API_URL toujours défini en prod).
export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';
// Appels du NAVIGATEUR : même origine que la page (Caddy en prod, réécriture Next en dev),
// pour que le cookie de session HttpOnly parte tout seul — y compris depuis palova.app
// (spec 2026-09-30).
export const BASE_URL = typeof window === 'undefined' ? API_BASE_URL : '';

// URL complète d'un fichier servi par le backend (ex. avatarUrl `/uploads/avatars/...`).
// Une URL déjà absolue (http/https) est renvoyée telle quelle — rétro-compat des logos
// partenaires saisis en URL externe avant le passage à l'upload de fichier.
export function assetUrl(path: string | null): string | null {
  if (!path) return null;
  return /^https?:\/\//i.test(path) ? path : `${API_BASE_URL}${path}`;
}

/** En-tête d'identité : seulement pour un VRAI jeton (appel serveur à serveur, rendu Next).
 *  Dans le navigateur, `token` n'est que le marqueur de `useAuth` et c'est le cookie qui parle. */
export function authHeader(token?: string | null): Record<string, string> {
  return token && token !== SESSION_MARKER ? { Authorization: `Bearer ${token}` } : {};
}

/** `?token=` seulement pour un vrai jeton (transition) ; avec le marqueur, le navigateur joint
 *  le cookie aux requêtes de même origine, `EventSource` et `<img>` compris. */
export function tokenQuery(token: string | null | undefined): string {
  return token && token !== SESSION_MARKER ? `?token=${encodeURIComponent(token)}` : '';
}

export function request<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
  const read = (options.method || 'GET').toUpperCase() === 'GET';
  const load = () => requestUncached<T>(path, options, token);
  return read ? agendaRequest(path, token, load) : load();
}

async function requestUncached<T>(
  path: string,
  options: RequestInit = {},
  token?: string,
): Promise<T> {
  const headers: HeadersInit = {
    'Content-Type': 'application/json',
    ...authHeader(token),
    ...(options.headers as Record<string, string> ?? {}),
  };

  const res = await fetch(`${BASE_URL}${path}`, { ...options, headers });

  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    // Jeton mort → DÉCONNECTER, au lieu de remonter « Token invalide » dans un bandeau.
    // ⚠️ `token` doit avoir été envoyé : un 401 sur une lecture ANONYME d'une page publique
    // est normal (blocs personnels d'un club-house, par exemple), et y rediriger enverrait un
    // visiteur vers /login sans raison. Le reste des garde-fous — navigateur seulement, jamais
    // depuis /login — vit dans `expireSession()`.
    if (res.status === 401 && token) expireSession(body.error);
    if (res.status === 403 && body?.code === DEMO_READ_ONLY_CODE) announceDemoReadOnly();
    const err = new Error(body.error || `HTTP ${res.status}`);
    (err as Error & { status?: number }).status = res.status;
    if (body && typeof body.subject === 'string') (err as Error & { subject?: string }).subject = body.subject;
    if (body && typeof body.count === 'number') (err as Error & { count?: number }).count = body.count;
    throw err;
  }

  const body = await res.json() as T;
  if ((options.method || 'GET').toUpperCase() !== 'GET') agendaMutation(path);
  return body;
}
