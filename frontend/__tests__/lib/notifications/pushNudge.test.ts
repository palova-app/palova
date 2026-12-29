import { pushNudgeState } from '@/lib/notifications/pushNudge';

describe('pushNudgeState', () => {
  it('invite à activer quand la permission n’a jamais été demandée', () => {
    expect(pushNudgeState({ signedIn: true, push: 'default' })).toBe('ask');
  });

  it('invite à INSTALLER sur un iPhone pas encore sur l’écran d’accueil', () => {
    expect(pushNudgeState({ signedIn: true, push: 'ios-needs-install' })).toBe('install');
  });

  it('se tait quand le push est déjà activé', () => {
    expect(pushNudgeState({ signedIn: true, push: 'granted' })).toBe('hidden');
  });

  // ⚠️ Le cas qui compte : un refus au navigateur ne se répare PAS depuis la page. Un bouton
  // « Activer » y serait un bouton mort, qui n'accuse l'utilisateur que de son propre choix.
  it('se tait quand la permission a été REFUSÉE au navigateur', () => {
    expect(pushNudgeState({ signedIn: true, push: 'denied' })).toBe('hidden');
  });

  it('se tait quand le navigateur ne sait pas faire de push', () => {
    expect(pushNudgeState({ signedIn: true, push: 'unsupported' })).toBe('hidden');
  });

  // Sans session, `savePushSubscription` n'aurait aucun compte où ranger l'abonnement.
  it('se tait pour un visiteur non connecté, même si tout est possible', () => {
    expect(pushNudgeState({ signedIn: false, push: 'default' })).toBe('hidden');
    expect(pushNudgeState({ signedIn: false, push: 'ios-needs-install' })).toBe('hidden');
  });
});
