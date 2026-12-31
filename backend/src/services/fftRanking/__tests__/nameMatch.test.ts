import { isNearFftName, leagueMatchesRegion } from '../nameMatch';

describe('isNearFftName', () => {
  it.each([
    ['martin|paul', 'paul|martin', 'nom et prénom inversés'],
    ['dupuis|inigo', 'dupuis martinez|inigo', 'nom composé dont une partie manque'],
    ['de la tour|marc', 'delatour|marc', 'espaces'],
    ['montarede|paul', 'montayrede|paul', 'une lettre de travers'],
    ['martin|jean', 'martin|jean pierre', 'prénom composé'],
    ['martin|alex', 'martin|alexandre', 'diminutif'],
  ])('%s ~ %s (%s)', (a, b) => {
    expect(isNearFftName(a, b)).toBe(true);
    expect(isNearFftName(b, a)).toBe(true);
  });
  it.each([
    ['martin|paul', 'martin|jacques'], ['martin|paul', 'durand|paul'], ['petit|luc', 'petit|lua'],
    ['martin|paul', 'marti|paula'], ['martin|paul', 'martin|paul'], ['martin|paul', ''],
  ])('%s ≠ %s', (a, b) => expect(isNearFftName(a, b)).toBe(false));
});

describe('leagueMatchesRegion', () => {
  it.each([
    ['OCCITANIE', 'Occitanie'], ['PROVENCE ALPES CO...', "Provence-Alpes-Côte d'Azur"], ['AUVERGNE RHONE-AL...', 'Auvergne-Rhône-Alpes'],
    ['BOURGOGNE FRANCH...', 'Bourgogne-Franche-Comté'], ['CENTRE VAL DE LOIRE', 'Centre-Val de Loire'], ['ILE DE FRANCE', 'Île-de-France'],
    ['PAYS DE LA LOIRE', 'Pays de la Loire'], ['REUNION - MAYOTTE', 'La Réunion'], ['REUNION - MAYOTTE', 'Mayotte'], ['GUADELOUPE ST MAR...', 'Guadeloupe'],
  ])('%s = %s', (l, r) => expect(leagueMatchesRegion(l, r)).toBe(true));
  it('refuse une autre région ou une région vide', () => {
    expect(leagueMatchesRegion('OCCITANIE', 'Bretagne')).toBe(false);
    expect(leagueMatchesRegion('OCCITANIE', '')).toBe(false);
  });
});
