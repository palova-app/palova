import { clubLegalComplete, missingLegalFields, LEGAL_SOCLE_FIELDS, LEGAL_SOCLE_LABELS } from '../../../lib/club/legalSocle';

const complete = {
  legalEntityName: 'Padel Arena SAS', legalForm: 'SAS', siret: '12345678900012',
  legalRepresentative: 'Camille Dupont', legalEmail: 'contact@arena.fr',
  legalPhone: '0100000000', mediatorName: 'CM2C',
};

describe('legalSocle (front)', () => {
  it('clubLegalComplete miroir du backend', () => {
    expect(clubLegalComplete(complete)).toBe(true);
    expect(clubLegalComplete({ ...complete, legalEmail: null })).toBe(false);
  });

  it('missingLegalFields', () => {
    expect(missingLegalFields({ ...complete, legalForm: null })).toEqual(['legalForm']);
  });

  it('un libellé existe pour chaque champ du socle', () => {
    for (const f of LEGAL_SOCLE_FIELDS) expect(LEGAL_SOCLE_LABELS[f]).toBeTruthy();
  });
});
