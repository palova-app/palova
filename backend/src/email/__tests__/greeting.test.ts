import { displayContactName, greetingLine } from '../templates/greeting';
import { buildProspectEmail } from '../templates/prospectEmail';
import { buildProspectShortEmail } from '../templates/prospectShortEmail';
import { buildProspectFollowUpEmail } from '../templates/prospectFollowUpEmail';

describe('displayContactName / l ordre prenom-nom', () => {
  // La convention francaise : le nom de famille en capitales. C est le SEUL indice utilise.
  it('remet le prenom devant quand le nom est en capitales', () => {
    expect(displayContactName('SIMONNEAUX Alain')).toBe('Alain Simonneaux');
    expect(displayContactName('DE LA TOUR Pierre')).toBe('Pierre de la Tour');
  });

  it('ne touche a rien quand aucun indice ne le permet', () => {
    expect(displayContactName('ALAIN SIMONNEAUX')).toBe('Alain Simonneaux');
    expect(displayContactName('alain simonneaux')).toBe('Alain Simonneaux');
    expect(displayContactName('Alain Simonneaux')).toBe('Alain Simonneaux');
  });
});

describe('displayContactName — la casse', () => {
  // Les deux formes que crachent les annuaires et les procès-verbaux.
  it('redresse un nom tout en majuscules ou tout en minuscules', () => {
    expect(displayContactName('ALAIN SIMONNEAUX')).toBe('Alain Simonneaux');
    expect(displayContactName('alain simonneaux')).toBe('Alain Simonneaux');
  });

  // ⚠️ Une casse mixte a été VOULUE par son auteur : la recalculer l'abîmerait.
  it('ne touche pas à une casse déjà mixte', () => {
    expect(displayContactName('Jean-Pierre de La Fontaine')).toBe('Jean-Pierre de La Fontaine');
    expect(displayContactName('Sophie McCarthy')).toBe('Sophie McCarthy');
  });

  it('capitalise après un trait d’union et une apostrophe', () => {
    expect(displayContactName('JEAN-PIERRE DUPONT')).toBe('Jean-Pierre Dupont');
    expect(displayContactName("marc d'alessandro")).toBe("Marc D'Alessandro");
  });

  it('laisse les particules en minuscules, sauf en tête', () => {
    expect(displayContactName('PIERRE DE LA TOUR')).toBe('Pierre de la Tour');
    expect(displayContactName('de gaulle')).toBe('De Gaulle');
  });

  it('retire la civilité', () => {
    expect(displayContactName('M. Alain Simonneaux')).toBe('Alain Simonneaux');
    expect(displayContactName('Mme Stéphanie Vidal')).toBe('Stéphanie Vidal');
  });
});

describe('displayContactName — ce qu’on refuse d’écrire', () => {
  // ⚠️ DOCTRINE : dans le doute, on n'écrit rien. Cette lettre part 40 fois par jour sous le
  // nom d'Emil ; « Bonjour Le Président, » ou « Bonjour 0639980002, » fait plus de mal que
  // « Bonjour, ».
  it.each([
    ['vide', ''],
    ['absent', null],
    ['espaces', '   '],
    ['trop court', 'JP'],
    ['un téléphone', '06 39 98 00 02'],
    ['une adresse email', 'alain@club.fr'],
    ['une URL', 'https://club.fr'],
    ['une fonction, pas un nom', 'Le Président'],
    ['le nom du club', 'Tennis Club de Blagnac'],
    ['un service', 'Contact'],
    ['un roman', 'A'.repeat(61)],
  ])('refuse %s', (_cas, valeur) => {
    expect(displayContactName(valeur as string | null)).toBeNull();
  });

  it('accepte un prénom seul, assez long pour en être un', () => {
    expect(displayContactName('Alain')).toBe('Alain');
    expect(displayContactName('Ali')).toBe('Ali');
  });
});

describe('greetingLine', () => {
  it('nomme quand on sait, et se tait quand on ne sait pas', () => {
    expect(greetingLine('SIMONNEAUX Alain')).toBe('Bonjour Alain Simonneaux,');
    expect(greetingLine(null)).toBe('Bonjour,');
    expect(greetingLine('Le Président')).toBe('Bonjour,');
  });
});

// Le RACCORD : trois lettres, un seul module de salutation. Sans ce test, le nom pourrait
// dormir en base et aucune suite ne le verrait (le module, lui, resterait vert).
const base = {
  clubName: 'Padel Altitude',
  platformUrl: 'https://palova.fr/?c=K7M2QX',
  demoUrl: 'https://demo.palova.fr/?c=K7M2QX',
  unsubscribeUrl: 'https://api.palova.fr/api/invite/stop?token=abc.def',
};

describe('les TROIS lettres nomment le dirigeant', () => {
  const lettres = [
    ['longue', buildProspectEmail],
    ['courte', buildProspectShortEmail],
    ['relance', buildProspectFollowUpEmail],
  ] as const;

  it.each(lettres)('%s : ouvre sur le nom quand on le connait', (_nom, build) => {
    const mail = build({ ...base, contactName: 'SIMONNEAUX Alain' });
    expect(mail.text).toContain('Bonjour Alain Simonneaux,');
    expect(mail.text).not.toMatch(/^Bonjour,/);
  });

  it.each(lettres)('%s : retombe sur « Bonjour, » sans nom', (_nom, build) => {
    for (const valeur of [undefined, null, 'Le President']) {
      const mail = build({ ...base, contactName: valeur as string | null });
      expect(mail.text).toContain('Bonjour,');
      expect(mail.text).not.toContain('Bonjour Le');
    }
  });

  // Les deux lettres mises en page portent aussi la salutation dans leur HTML.
  it.each([['longue', buildProspectEmail], ['relance', buildProspectFollowUpEmail]] as const)(
    '%s : le HTML porte le nom, echappe, et plus aucun gabarit',
    (_nom, build) => {
      const mail = build({ ...base, contactName: 'alain simonneaux' });
      expect(mail.html).toContain('Bonjour Alain Simonneaux,');
      expect(mail.html).not.toContain('{{GREETING}}');
      const injecte = build({ ...base, contactName: 'Jean <b>Gras</b>' });
      expect(injecte.html).not.toContain('<b>Gras</b>');
    },
  );
});
