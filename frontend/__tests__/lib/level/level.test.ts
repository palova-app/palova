import { readFileSync } from 'fs';
import { join } from 'path';
import {
  sportHasLevels, sportHasOpenMatches, sportHasTeams,
  OPEN_MATCH_SPORT_KEYS, TEAMED_SPORT_KEYS, LEVEL_SPORT_KEY,
} from '../../../lib/level/level';

describe('sportHasLevels', () => {
  it('padel → true', () => expect(sportHasLevels('padel')).toBe(true));
  it('tennis → false', () => expect(sportHasLevels('tennis')).toBe(false));
  it('undefined → false', () => expect(sportHasLevels(undefined)).toBe(false));
  it('null → false', () => expect(sportHasLevels(null)).toBe(false));
});

describe('sportHasOpenMatches', () => {
  it('padel → true', () => expect(sportHasOpenMatches('padel')).toBe(true));
  it('tennis → true (il ouvre des parties SANS avoir de niveau)', () => expect(sportHasOpenMatches('tennis')).toBe(true));
  it('badminton → false', () => expect(sportHasOpenMatches('badminton')).toBe(false));
  it('undefined → false', () => expect(sportHasOpenMatches(undefined)).toBe(false));
  it('null → false', () => expect(sportHasOpenMatches(null)).toBe(false));

  // ⚠️ Les deux prédicats ne doivent PAS fusionner : le tennis ouvre des parties et n'entre
  // pas dans le Glicko. Si un jour ils devenaient équivalents, c'est que le tennis a été
  // ajouté à `sportHasLevels` — et ses matchs comptent alors pour le classement du club.
  it('les deux prédicats restent distincts', () => {
    expect(sportHasOpenMatches('tennis')).toBe(true);
    expect(sportHasLevels('tennis')).toBe(false);
  });
});

describe('sportHasTeams', () => {
  it('padel → true', () => expect(sportHasTeams('padel')).toBe(true));
  it('squash → true (deux camps, sans parties ouvertes)', () => expect(sportHasTeams('squash')).toBe(true));
  it('badminton → true', () => expect(sportHasTeams('badminton')).toBe(true));
  it('pickleball → true', () => expect(sportHasTeams('pickleball')).toBe(true));
  // ⚠️ Liste EXPLICITE, jamais « tout sauf » : un sport inconnu (une salle, un mur
  // d'entraînement) n'oppose personne, un « VS » y serait faux.
  it('sport inconnu → false', () => expect(sportHasTeams('fitness')).toBe(false));
  it('undefined → false', () => expect(sportHasTeams(undefined)).toBe(false));
  it('null → false', () => expect(sportHasTeams(null)).toBe(false));

  // ⚠️ TROISIÈME question, à ne fusionner avec aucune des deux autres : le squash a deux camps,
  // n'entre pas dans /parties (aucune partie ouverte) et n'a pas de niveau Palova.
  it('les trois prédicats restent distincts', () => {
    expect(sportHasTeams('squash')).toBe(true);
    expect(sportHasOpenMatches('squash')).toBe(false);
    expect(sportHasLevels('squash')).toBe(false);
  });
});

// Miroir gardé aligné en LISANT le fichier backend (modèle courtType.test.ts / scoreFormat.test.ts) :
// un sport ajouté d'un seul côté fait échouer cette suite.
const SOURCE_BACKEND = readFileSync(
  join(__dirname, '..', '..', '..', '..', 'backend', 'src', 'services', 'rating', 'level.ts'),
  'utf8',
);

describe('level — alignement avec le backend', () => {
  it('OPEN_MATCH_SPORT_KEYS : mêmes clés des deux côtés', () => {
    const m = SOURCE_BACKEND.match(/OPEN_MATCH_SPORT_KEYS = \[([^\]]*)\]/);
    expect(m).toBeTruthy();
    const backKeys = m![1].split(',').map((s) => s.trim().replace(/^'|'$/g, '')).filter(Boolean);
    expect(backKeys).toEqual([...OPEN_MATCH_SPORT_KEYS]);
  });

  it('TEAMED_SPORT_KEYS : mêmes clés des deux côtés', () => {
    const m = SOURCE_BACKEND.match(/TEAMED_SPORT_KEYS = \[([^\]]*)\]/);
    expect(m).toBeTruthy();
    const backKeys = m![1].split(',').map((s) => s.trim().replace(/^'|'$/g, '')).filter(Boolean);
    expect(backKeys).toEqual([...TEAMED_SPORT_KEYS]);
  });

  it('LEVEL_SPORT_KEY : même sport noté des deux côtés', () => {
    expect(SOURCE_BACKEND).toContain(`LEVEL_SPORT_KEY = '${LEVEL_SPORT_KEY}'`);
  });
});
