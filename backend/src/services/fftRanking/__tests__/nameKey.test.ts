import { fftNormalize, fftNameKey, splitFftPlayerName, isAnonymousFftName } from '../nameKey';

describe('fftNormalize', () => {
  it('retire accents, casse, tirets et apostrophes', () => {
    expect(fftNormalize("  Léa-Marie  D'Arc ")).toBe('lea marie d arc');
    expect(fftNormalize('MÜLLER')).toBe('muller');
    expect(fftNormalize('O’Neil')).toBe('o neil');
  });
});

describe('fftNameKey', () => {
  it('assemble NOM|prénom simplifiés', () => {
    expect(fftNameKey('Dupuis Martinez', 'Iñigo')).toBe('dupuis martinez|inigo');
    expect(fftNameKey('DUPUIS-MARTINEZ', 'INIGO')).toBe('dupuis martinez|inigo');
  });
  it("rend '' si une moitié manque", () => {
    expect(fftNameKey('', 'Paul')).toBe('');
    expect(fftNameKey('Dupont', '  ')).toBe('');
  });
});

describe('splitFftPlayerName', () => {
  it('prend la suite de mots en capitales comme NOM', () => {
    expect(splitFftPlayerName('DUPUIS MARTINEZ Inigo')).toEqual({ lastName: 'DUPUIS MARTINEZ', firstName: 'Inigo' });
    expect(splitFftPlayerName('GARNIER Léa')).toEqual({ lastName: 'GARNIER', firstName: 'Léa' });
  });
  it('garde toujours au moins un mot de prénom', () => {
    expect(splitFftPlayerName('GERARD CLEMENT')).toEqual({ lastName: 'GERARD', firstName: 'CLEMENT' });
  });
});

describe('isAnonymousFftName', () => {
  it('reconnaît « Joueur anonyme »', () => {
    expect(isAnonymousFftName('Joueur anonyme')).toBe(true);
    expect(isAnonymousFftName('ANONYME Paul')).toBe(false);
  });
});
