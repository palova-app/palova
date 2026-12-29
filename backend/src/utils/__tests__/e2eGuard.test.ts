import { assertE2eResetAllowed, E2E } from '../e2eGuard';
import { normalizeProspectCode } from '../../services/prospect/prospectCode';

describe('assertE2eResetAllowed', () => {
  const ok = { E2E_RESET_ALLOWED: '1', E2E_PASSWORD: 'un-mot-de-passe-long' };

  it('laisse passer quand la variable de la préprod est posée', () => {
    expect(assertE2eResetAllowed(ok)).toBe('un-mot-de-passe-long');
  });

  it('refuse sans E2E_RESET_ALLOWED (la prod et le dev ne la portent pas)', () => {
    expect(() => assertE2eResetAllowed({ E2E_PASSWORD: 'un-mot-de-passe-long' })).toThrow(/E2E_RESET_ALLOWED/);
  });

  it('refuse toute autre valeur que 1', () => {
    expect(() => assertE2eResetAllowed({ ...ok, E2E_RESET_ALLOWED: 'true' })).toThrow(/E2E_RESET_ALLOWED/);
  });

  it('refuse un mot de passe absent ou trop court', () => {
    expect(() => assertE2eResetAllowed({ E2E_RESET_ALLOWED: '1' })).toThrow(/E2E_PASSWORD/);
    expect(() => assertE2eResetAllowed({ E2E_RESET_ALLOWED: '1', E2E_PASSWORD: 'court' })).toThrow(/E2E_PASSWORD/);
  });
});

describe('E2E', () => {
  it('le code d’invitation respecte l’alphabet des codes prospects', () => {
    expect(normalizeProspectCode(E2E.inviteCode)).toBe(E2E.inviteCode);
  });

  it('toutes les adresses sont sur le domaine réservé .test', () => {
    for (const email of [E2E.staffEmail, E2E.player1Email, E2E.player2Email]) {
      expect(email.endsWith('@e2e.palova.test')).toBe(true);
    }
  });
});
