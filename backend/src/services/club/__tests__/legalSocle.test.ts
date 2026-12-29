import { LEGAL_SOCLE_SELECT, LEGAL_SOCLE_WHERE, clubLegalComplete, missingLegalFields } from '../legalSocle';

const complete = {
  legalEntityName: 'Padel Arena SAS', legalForm: 'SAS', siret: '12345678900012',
  legalRepresentative: 'Camille Dupont', legalEmail: 'contact@arena.fr',
  legalPhone: '0100000000', mediatorName: null,
};

describe('legalSocle', () => {
  it('LEGAL_SOCLE_SELECT sélectionne exactement les 6 champs', () => {
    expect(LEGAL_SOCLE_SELECT).toEqual({
      legalEntityName: true, legalForm: true, siret: true,
      legalRepresentative: true, legalEmail: true, legalPhone: true,
    });
  });

  it('LEGAL_SOCLE_WHERE exige les 6 champs non nuls', () => {
    expect(LEGAL_SOCLE_WHERE).toEqual({
      legalEntityName: { not: null }, legalForm: { not: null }, siret: { not: null },
      legalRepresentative: { not: null }, legalEmail: { not: null }, legalPhone: { not: null },
    });
  });

  it('clubLegalComplete: true seulement si les 6 champs sont renseignés (mediatorName absent n’en fait pas partie)', () => {
    expect(clubLegalComplete(complete)).toBe(true);
    expect(clubLegalComplete({ ...complete, siret: null })).toBe(false);
    expect(clubLegalComplete({ ...complete, legalPhone: '   ' })).toBe(false); // blanc = absent
  });

  it('missingLegalFields: liste les champs vides, respecte l’ordre du socle', () => {
    expect(missingLegalFields({ ...complete, siret: null, legalPhone: null })).toEqual(['siret', 'legalPhone']);
    expect(missingLegalFields(complete)).toEqual([]);
  });

  it('vatNumber, mediatorUrl et mediatorName ne font pas partie du socle (facultatifs — pas d’obligation Palova, même si la loi impose un médiateur pour le B2C)', () => {
    expect(Object.keys(LEGAL_SOCLE_SELECT)).not.toContain('vatNumber');
    expect(Object.keys(LEGAL_SOCLE_SELECT)).not.toContain('mediatorUrl');
    expect(Object.keys(LEGAL_SOCLE_SELECT)).not.toContain('mediatorName');
  });
});
