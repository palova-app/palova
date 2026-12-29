import { setClubContext, serverLogout, SESSION_EVENT } from '@/lib/session/session';

function clearCookies() {
  document.cookie.split(';').forEach((c) => {
    const name = c.split('=')[0].trim();
    if (name) document.cookie = `${name}=; max-age=0; path=/`;
  });
}

describe('session côté site (étape 2 : le jeton n\'est plus écrit par la page)', () => {
  beforeEach(clearCookies);

  it('setClubContext écrit clubId et annonce le changement, sans jamais écrire de jeton', () => {
    const seen = jest.fn();
    window.addEventListener(SESSION_EVENT, seen);
    setClubContext('club-1');
    expect(document.cookie).toContain('clubId=club-1');
    expect(document.cookie).not.toContain('token=');
    expect(seen).toHaveBeenCalled();
    window.removeEventListener(SESSION_EVENT, seen);
  });

  it('setClubContext(null) efface clubId', () => {
    setClubContext('club-1');
    setClubContext(null);
    expect(document.cookie).not.toContain('clubId=club-1');
  });

  it("serverLogout appelle POST /api/auth/logout sur l'origine de la page", async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true });
    (global as any).fetch = fetchMock;
    await serverLogout();
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/logout', { method: 'POST' });
  });

  it('serverLogout ne lève jamais', async () => {
    (global as any).fetch = jest.fn().mockRejectedValue(new Error('réseau'));
    await expect(serverLogout()).resolves.toBeUndefined();
  });
});
