import { buildProspectEmail } from '../templates/prospectEmail';
import { buildProspectShortEmail } from '../templates/prospectShortEmail';
import { buildProspectFollowUpEmail } from '../templates/prospectFollowUpEmail';

const input = {
  clubName: 'Padel Altitude',
  platformUrl: 'https://palova.fr/?c=K7M2QX',
  demoUrl: 'https://demo.palova.fr/?c=K7M2QX',
  unsubscribeUrl: 'https://api.palova.fr/api/invite/stop?token=abc.def',
};

// Les trois lettres disent que Palova démarre avec quelques clubs (Emil, 2026-12-04), et sans
// les mots qui font peur à un gérant.
describe('la phrase « parmi les premiers »', () => {
  const mails = {
    longue: buildProspectEmail(input),
    courte: buildProspectShortEmail(input),
    relance: buildProspectFollowUpEmail(input),
  };

  it.each(Object.entries(mails))('%s : présente en texte', (_nom, mail) => {
    expect(mail.text).toContain('Nous ouvrons Palova à quelques clubs pour commencer.');
    expect(mail.text).toContain('avec un accès direct à celui qui le construit.');
    expect(mail.text.toLowerCase()).not.toMatch(/b[eê]ta|testeur/);
  });

  it.each([['longue', mails.longue], ['relance', mails.relance]])('%s : présente en HTML, sans gabarit oublié', (_nom, mail) => {
    expect(mail.html).toContain('parmi les premiers</strong>');
    expect(mail.html).not.toContain('{{');
  });
});
