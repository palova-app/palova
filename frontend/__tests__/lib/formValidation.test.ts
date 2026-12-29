import { requiredText, requiredDateTime, optionalMinNumber } from '../../lib/formValidation';

describe('requiredText', () => {
  it('vide ou blanc → message', () => {
    expect(requiredText('')).toBe('Indiquez un nom.');
    expect(requiredText('   ')).toBe('Indiquez un nom.');
  });
  it('texte non vide (espaces autour tolérés) → valide', () => {
    expect(requiredText('Open de printemps')).toBeUndefined();
    expect(requiredText('  Mêlée  ')).toBeUndefined();
  });
});

describe('requiredDateTime', () => {
  const MSG = 'Choisissez une date et une heure de début.';
  it('vide → le message fourni', () => {
    expect(requiredDateTime('', MSG)).toBe(MSG);
  });
  it('renseigné (datetime-local) → valide', () => {
    expect(requiredDateTime('2026-09-17T18:00', MSG)).toBeUndefined();
  });
});

describe('optionalMinNumber', () => {
  const MSG = 'Doit être ≥ 1, ou laissez vide.';
  it('null (non renseigné) → toujours valide', () => {
    expect(optionalMinNumber(null, 1, MSG)).toBeUndefined();
  });
  it('sous le seuil → le message fourni', () => {
    expect(optionalMinNumber(0, 1, MSG)).toBe(MSG);
    expect(optionalMinNumber(-5, 0, 'Montant ≥ 0, ou laissez vide.')).toBe('Montant ≥ 0, ou laissez vide.');
  });
  it('au seuil ou au-dessus → valide', () => {
    expect(optionalMinNumber(1, 1, MSG)).toBeUndefined();
    expect(optionalMinNumber(0, 0, 'Montant ≥ 0, ou laissez vide.')).toBeUndefined();
    expect(optionalMinNumber(2.5, 1, MSG)).toBeUndefined(); // le serveur tronque, il n'exige pas un entier
  });
});
