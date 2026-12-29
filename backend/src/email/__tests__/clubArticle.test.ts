import { deClub } from '../templates/clubArticle';
import { buildProspectEmail } from '../templates/prospectEmail';
import { buildProspectShortEmail } from '../templates/prospectShortEmail';
import { buildProspectFollowUpEmail } from '../templates/prospectFollowUpEmail';

describe('deClub — « aux couleurs du 1675 Padel Club », jamais « de Le »', () => {
  it('contracte le et les', () => {
    expect(deClub('Le 1675 Padel Club')).toBe('du 1675 Padel Club');
    expect(deClub('Les Faisans du Parc')).toBe('des Faisans du Parc');
    expect(deClub('LE PUNTO')).toBe('du PUNTO');
  });

  it('élide devant une voyelle', () => {
    expect(deClub('Evergo')).toBe("d'Evergo");
    expect(deClub('ASM Chambourcy Tennis/Padel')).toBe("d'ASM Chambourcy Tennis/Padel");
  });

  it('laisse la, l\' , h et les consonnes', () => {
    expect(deClub('La Raquette')).toBe('de La Raquette');
    expect(deClub("L'Atelier Padel")).toBe("de L'Atelier Padel");
    expect(deClub('Hem Padel')).toBe('de Hem Padel');
    expect(deClub('Taurus Padel')).toBe('de Taurus Padel');
  });

  it('ne prend pas un nom qui commence par « Le » sans espace pour un article', () => {
    expect(deClub('Lemon Padel Baillargues')).toBe('de Lemon Padel Baillargues');
  });
});

describe('les trois lettres', () => {
  const input = {
    clubName: 'Le Punto', contactName: null, platformUrl: 'https://palova.fr/?c=X',
    demoUrl: 'https://demo.palova.fr/?c=X', unsubscribeUrl: 'https://palova.fr/d?c=X',
  };
  it.each([
    ['longue', buildProspectEmail], ['courte', buildProspectShortEmail], ['relance', buildProspectFollowUpEmail],
  ])('lettre %s : « du Punto » en HTML et en texte', (_n, build) => {
    const { html, text } = build(input);
    // La lettre courte est en texte seul (html vide).
    for (const s of [html, text].filter(Boolean)) {
      expect(s).not.toMatch(/couleurs de Le /);
      expect(s).toContain('couleurs du Punto');
    }
  });
});
