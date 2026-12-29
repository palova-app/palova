import { PALOVA_BRAND_EMAIL } from '../mailer';

// Marque des emails PLATEFORME (code de validation, réinitialisation de mot de passe) :
// ici le responsable de traitement est Palova, pas un club — d'où une raison de réception
// et une politique de confidentialité qui lui sont propres.
describe('PALOVA_BRAND_EMAIL — mentions des emails plateforme', () => {
  it('porte la politique de confidentialité de la plateforme', () => {
    expect(PALOVA_BRAND_EMAIL.privacyUrl).toContain('/confidentialite');
  });

  it('annonce la raison de réception sans prétendre à une adhésion de club', () => {
    expect(PALOVA_BRAND_EMAIL.receiptNote).toBeTruthy();
    // « en tant que membre de Palova » serait faux : le code de validation part AVANT
    // que le compte n'existe.
    expect(PALOVA_BRAND_EMAIL.receiptNote).not.toContain('membre');
  });

  it('n’expose pas de désabonnement : ces emails sont transactionnels', () => {
    expect(PALOVA_BRAND_EMAIL.unsubscribeUrl).toBeFalsy();
  });
});
