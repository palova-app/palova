'use client';
import { useState, useEffect } from 'react';
import { getCookie, serverLogout, SESSION_EVENT } from '@/lib/session/session';
import { AUTH_HINT_COOKIE, CLUB_ID_COOKIE } from '../access/roots';
import { SESSION_MARKER } from '../session/sessionMarker';

export { SESSION_MARKER };

interface AuthState { token: string | null; signedIn: boolean; clubId: string | null; ready: boolean; }

/**
 * Session vue par la page : le témoin `pv_auth` (non secret), jamais le jeton, qui vit dans
 * un cookie HttpOnly. `token` vaut `SESSION_MARKER` quand une session existe.
 */
export function useAuth(): AuthState {
  const [state, setState] = useState<AuthState>({ token: null, signedIn: false, clubId: null, ready: false });
  useEffect(() => {
    const read = () => {
      const signedIn = getCookie(AUTH_HINT_COOKIE) === '1';
      setState({ token: signedIn ? SESSION_MARKER : null, signedIn, clubId: getCookie(CLUB_ID_COOKIE), ready: true });
    };
    read();
    // Une session réécrite en cours de navigation (connexion, changement de mot de passe)
    // doit être reprise sans recharger la page.
    window.addEventListener(SESSION_EVENT, read);
    return () => window.removeEventListener(SESSION_EVENT, read);
  }, []);
  return state;
}

/** Déconnexion : le serveur efface la session, puis écran de connexion. */
export function logout(): void {
  void serverLogout().finally(() => window.location.assign('/login'));
}
