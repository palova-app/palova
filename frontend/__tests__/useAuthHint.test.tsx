import { renderHook, act } from '@testing-library/react';
import { useAuth, SESSION_MARKER } from '@/lib/hooks/useAuth';
import { SESSION_EVENT } from '@/lib/session/session';

function clearCookies() {
  document.cookie.split(';').forEach((c) => {
    const name = c.split('=')[0].trim();
    if (name) document.cookie = `${name}=; max-age=0; path=/`;
  });
}

describe('useAuth (témoin pv_auth)', () => {
  beforeEach(clearCookies);

  it('sans témoin : pas de session', () => {
    const { result } = renderHook(() => useAuth());
    expect(result.current).toMatchObject({ token: null, signedIn: false, ready: true });
  });

  it('témoin présent : token vaut le marqueur, jamais un vrai jeton', () => {
    document.cookie = 'pv_auth=1; path=/';
    document.cookie = 'clubId=c1; path=/';
    const { result } = renderHook(() => useAuth());
    expect(result.current).toMatchObject({ token: SESSION_MARKER, signedIn: true, clubId: 'c1' });
  });

  it("un ancien cookie token lisible n'ouvre PAS de session côté page", () => {
    document.cookie = 'token=vieux.jwt.lisible; path=/';
    const { result } = renderHook(() => useAuth());
    expect(result.current.signedIn).toBe(false);
  });

  it('relit au signal de session', () => {
    const { result } = renderHook(() => useAuth());
    document.cookie = 'pv_auth=1; path=/';
    act(() => { window.dispatchEvent(new Event(SESSION_EVENT)); });
    expect(result.current.signedIn).toBe(true);
  });
});
