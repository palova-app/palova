import { normalizeSearch, matchHasPlayer, SearchablePlayer } from '../playerMatchSearch';

const SUBJECT = 'u-sujet';
const PLAYERS: SearchablePlayer[] = [
  { userId: SUBJECT, firstName: 'Inès', lastName: 'Faure' },
  { userId: 'u-jean', firstName: 'Jean', lastName: 'Dupont' },
  { userId: 'u-lea', firstName: 'Léa', lastName: 'Girard' },
];

describe('normalizeSearch', () => {
  it('retire les accents, la casse et les espaces superflus', () => {
    expect(normalizeSearch('  Léa   GIRARD ')).toBe('lea girard');
  });
});

describe('matchHasPlayer', () => {
  it('une recherche vide ne filtre rien', () => {
    expect(matchHasPlayer(PLAYERS, '', SUBJECT)).toBe(true);
    expect(matchHasPlayer(PLAYERS, '   ', SUBJECT)).toBe(true);
  });

  it('trouve un joueur malgré les accents et la casse', () => {
    expect(matchHasPlayer(PLAYERS, 'lea', SUBJECT)).toBe(true);
    expect(matchHasPlayer(PLAYERS, 'GIRARD', SUBJECT)).toBe(true);
  });

  it('trouve sur un début de nom', () => {
    expect(matchHasPlayer(PLAYERS, 'dup', SUBJECT)).toBe(true);
  });

  it('exige que tous les mots portent sur le MÊME joueur', () => {
    expect(matchHasPlayer(PLAYERS, 'jean dupont', SUBJECT)).toBe(true);
    // « Jean » et « Girard » existent, mais pas sur la même personne.
    expect(matchHasPlayer(PLAYERS, 'jean girard', SUBJECT)).toBe(false);
  });

  // ⚠️ Sans cette exclusion, chercher son propre nom sur sa fiche renvoie tout l'historique.
  it('ignore le sujet de la fiche', () => {
    expect(matchHasPlayer(PLAYERS, 'ines', SUBJECT)).toBe(false);
    expect(matchHasPlayer(PLAYERS, 'faure', SUBJECT)).toBe(false);
  });

  it('rend faux quand personne ne correspond', () => {
    expect(matchHasPlayer(PLAYERS, 'zoltan', SUBJECT)).toBe(false);
  });
});
