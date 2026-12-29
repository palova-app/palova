import {
  ageFromKey, birthDateSummary, birthDateText, maskBirthDate, parseBirthDate,
} from '../../lib/birthDate';

const TODAY = '2026-08-04';

describe('maskBirthDate', () => {
  it('pose les « / » toute seule au fil de la frappe', () => {
    expect(maskBirthDate('1', '')).toBe('1');
    expect(maskBirthDate('14', '1')).toBe('14/');
    expect(maskBirthDate('14/0', '14/')).toBe('14/0');
    expect(maskBirthDate('14/03', '14/0')).toBe('14/03/');
    expect(maskBirthDate('14/03/1985', '14/03/198')).toBe('14/03/1985');
  });

  it('ne remet PAS le séparateur pendant un effacement (sinon le champ est ineffaçable)', () => {
    expect(maskBirthDate('14', '14/')).toBe('14');
    expect(maskBirthDate('14/03', '14/03/')).toBe('14/03');
  });

  it('ignore tout ce qui n’est pas un chiffre et plafonne à 8', () => {
    expect(maskBirthDate('14.03.1985', '')).toBe('14/03/1985');
    expect(maskBirthDate('14-03-1985', '')).toBe('14/03/1985');
    expect(maskBirthDate('140319855', '14/03/1985')).toBe('14/03/1985');
  });

  it('reconnaît un collage ISO (format des payloads) au lieu de le découper en 19/85/…', () => {
    expect(maskBirthDate('1985-03-14', '')).toBe('14/03/1985');
  });
});

describe('parseBirthDate', () => {
  it('rend la clé YYYY-MM-DD d’une date valide', () => {
    expect(parseBirthDate('14/03/1985', TODAY)).toEqual({ key: '1985-03-14', error: null, incomplete: false });
    expect(parseBirthDate('14031985', TODAY).key).toBe('1985-03-14');
  });

  it('vide = ni valeur ni erreur ; partiel = incomplet', () => {
    expect(parseBirthDate('', TODAY)).toEqual({ key: null, error: null, incomplete: true });
    const partial = parseBirthDate('14/03', TODAY);
    expect(partial.key).toBeNull();
    expect(partial.incomplete).toBe(true);
    expect(partial.error).toBe('Date incomplète (jj/mm/aaaa)');
  });

  it('refuse une date qui n’existe pas, années bissextiles comprises', () => {
    expect(parseBirthDate('31/02/1990', TODAY).error).toBe('Cette date n’existe pas');
    expect(parseBirthDate('29/02/1989', TODAY).error).toBe('Cette date n’existe pas');
    expect(parseBirthDate('29/02/1988', TODAY).key).toBe('1988-02-29');
  });

  it('refuse un mois hors 01-12 et une année d’avant 1900', () => {
    expect(parseBirthDate('14/13/1985', TODAY).error).toBe('Mois invalide (01 à 12)');
    expect(parseBirthDate('14/03/1899', TODAY).error).toBe('Année invalide (après 1900)');
  });

  it('refuse le futur, accepte aujourd’hui', () => {
    expect(parseBirthDate('05/08/2026', TODAY).error).toBe('Date dans le futur');
    expect(parseBirthDate('04/08/2026', TODAY).key).toBe('2026-08-04');
  });
});

describe('libellés', () => {
  it('birthDateText rend la clé en jj/mm/aaaa sans passer par Date', () => {
    expect(birthDateText('1985-03-14')).toBe('14/03/1985');
  });

  it('ageFromKey compte les années révolues (anniversaire pas encore passé)', () => {
    expect(ageFromKey('1985-03-14', TODAY)).toBe(41);
    expect(ageFromKey('1985-12-14', TODAY)).toBe(40);
    expect(ageFromKey('1985-08-04', TODAY)).toBe(41);
    expect(ageFromKey('1985-08-05', TODAY)).toBe(40);
  });

  it('birthDateSummary confirme la saisie en toutes lettres avec l’âge', () => {
    expect(birthDateSummary('1985-03-14', TODAY)).toBe('14 mars 1985 · 41 ans');
    expect(birthDateSummary('2025-08-05', TODAY)).toBe('5 août 2025 · moins d’un an');
    expect(birthDateSummary('2025-08-04', TODAY)).toBe('4 août 2025 · 1 an');
  });
});
