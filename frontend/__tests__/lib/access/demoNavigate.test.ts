import { isAuthPath } from '@/lib/access/demoNavigate';

describe('isAuthPath', () => {
  it('reconnaît les pages qui ne redirigent PAS un visiteur déjà connecté', () => {
    // ⚠️ C'est là que le bandeau de démonstration se cassait : /login recharge /login.
    expect(isAuthPath('/login')).toBe(true);
    expect(isAuthPath('/register')).toBe(true);
    expect(isAuthPath('/forgot-password')).toBe(true);
    expect(isAuthPath('/reset-password')).toBe(true);
    expect(isAuthPath('/session-bridge')).toBe(true);
  });

  it('accepte un sous-chemin (jeton de réinitialisation dans l’URL)', () => {
    expect(isAuthPath('/reset-password/abc123')).toBe(true);
  });

  it('rend faux sur les pages ordinaires, où recharger en place est le bon geste', () => {
    expect(isAuthPath('/')).toBe(false);
    expect(isAuthPath('/parties')).toBe(false);
    expect(isAuthPath('/reserver')).toBe(false);
    expect(isAuthPath('/me/reservations')).toBe(false);
  });

  it('ne se laisse pas piéger par un chemin qui COMMENCE comme une page d’auth', () => {
    // `/loginance` n'existe pas, mais la garde doit être ancrée au segment, pas au préfixe.
    expect(isAuthPath('/loginateur')).toBe(false);
  });
});
