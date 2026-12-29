import { prospectToken, verifyProspectToken } from '../prospectToken';

describe('prospectToken', () => {
  it('aller-retour : le token signé rend l’id du prospect', () => {
    expect(verifyProspectToken(prospectToken('p-123'))).toBe('p-123');
  });

  it('signature altérée → null', () => {
    const t = prospectToken('p-123');
    expect(verifyProspectToken(t.slice(0, -2) + 'aa')).toBeNull();
    expect(verifyProspectToken('nimporte')).toBeNull();
    expect(verifyProspectToken('')).toBeNull();
  });

  it('un token de désinscription utilisateur n’ouvre pas celui d’un prospect', () => {
    // Préfixe de domaine distinct : les deux HMAC ne doivent jamais être interchangeables.
    expect(verifyProspectToken(Buffer.from('p-123').toString('base64url'))).toBeNull();
  });
});
