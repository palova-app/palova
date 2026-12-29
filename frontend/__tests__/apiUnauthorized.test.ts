/**
 * Un jeton mort doit DÉCONNECTER, pas afficher un bandeau rouge.
 *
 * Avant le 2026-08-05, `request()` remontait le message du serveur (« Token invalide ») tel
 * quel : le cookie restait en place, l'utilisateur restait « connecté » sur une application
 * qui échouait à chaque page, sans autre sortie que de trouver lui-même le bouton de
 * déconnexion. Ça arrive à tout joueur qui change son mot de passe (`tokenVersion` est
 * incrémenté côté serveur) ou dont le compte est supprimé.
 *
 * Ce fichier teste la DÉCISION (quand expirer), prise par `request()`. Le GESTE lui-même
 * (vider le cookie, composer `/login?next=…`) vit dans `expireSession()` : jsdom interdit
 * d'espionner `window.location.assign`, et la construction du `?next=` est déjà couverte par
 * `authGate.test.ts` (`loginRedirectQuery`).
 */
import { expireSession } from '@/lib/session/session';

jest.mock('@/lib/session/session', () => ({ expireSession: jest.fn() }));

function reply(status: number, body: unknown) {
  (global.fetch as jest.Mock) = jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    statusText: 'x',
    json: async () => body,
  });
}

describe('request() — 401 sur un appel authentifié', () => {
  beforeEach(() => jest.clearAllMocks());

  it('expire la session quand un appel PORTEUR DE JETON reçoit un 401', async () => {
    reply(401, { error: 'Token invalide' });
    const { api } = await import('@/lib/api');
    await expect(api.getMyReservations('jeton-mort')).rejects.toThrow('Token invalide');

    expect(expireSession).toHaveBeenCalledTimes(1);
  });

  // Un emprunt d'identité clos n'est pas une session morte : `expireSession` doit savoir
  // pourquoi, pour renvoyer vers la restauration au lieu de tout déconnecter.
  it('transmet la raison du refus à expireSession', async () => {
    reply(401, { error: 'IMPERSONATION_ENDED' });
    const { api } = await import('@/lib/api');
    await expect(api.getMyReservations('session-cookie')).rejects.toThrow('IMPERSONATION_ENDED');
    expect(expireSession).toHaveBeenCalledWith('IMPERSONATION_ENDED');
  });

  it("n'expire RIEN pour un anonyme : un 401 sans jeton est normal sur une page publique", async () => {
    reply(401, { error: 'Authentification requise' });
    const { api } = await import('@/lib/api');
    await expect(api.getClub('demo')).rejects.toThrow();

    expect(expireSession).not.toHaveBeenCalled();
  });

  it("n'expire rien sur une autre erreur : un 403 ne tue pas la session", async () => {
    reply(403, { error: 'NOT_A_REFEREE' });
    const { api } = await import('@/lib/api');
    await expect(api.getMyReservations('jeton-valide')).rejects.toThrow();

    expect(expireSession).not.toHaveBeenCalled();
  });

  it("laisse remonter l'erreur : l'appelant ne doit pas croire que l'appel a réussi", async () => {
    reply(401, { error: 'Token invalide' });
    const { api } = await import('@/lib/api');
    await expect(api.getMyReservations('jeton-mort')).rejects.toMatchObject({ status: 401 });
  });
});
