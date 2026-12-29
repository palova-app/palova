import fs from 'fs';
import path from 'path';
import {
  scoreLine, canRecordResult, validSets, winnerFromSets, splitTeams, teamFirstNamesLabel,
  MIN_MATCH_SETS, MAX_MATCH_SETS, MAX_GAMES_PER_SET, MAX_LAST_SET_POINTS, MIN_GAMES_TO_WIN_SET,
} from '@/lib/match/match';
import { emptyGrid, keypadValues } from '@/lib/match/scoreGrid';

describe('scoreLine', () => {
  it('formate les sets', () => expect(scoreLine([[6, 4], [3, 6], [7, 5]])).toBe('6-4 / 3-6 / 7-5'));
  it('vide → tiret', () => expect(scoreLine([])).toBe('—'));
});

describe('canRecordResult', () => {
  const base = { endTime: '2026-06-10T11:00:00Z', participants: [1, 2, 3, 4].map((i) => ({ userId: `u${i}` })) } as any;
  it('résa passée à 4 joueurs → true', () => expect(canRecordResult(base, new Date('2026-06-11T00:00:00Z'))).toBe(true));
  it('résa future → false', () => expect(canRecordResult(base, new Date('2026-06-09T00:00:00Z'))).toBe(false));
  it('moins de 4 joueurs → false', () =>
    expect(canRecordResult({ ...base, participants: [{ userId: 'u1' }] }, new Date('2026-06-11T00:00:00Z'))).toBe(false));
});

describe('validSets / winnerFromSets', () => {
  // ⚠️ Règle du 2026-08-12 : 2 ou 3 manches, et une équipe en gagne STRICTEMENT plus que
  // l'autre — donc 2-0 ou 2-1. Le set unique et le 1-1 ne sont plus des matchs valides.
  it('2 ou 3 manches, scores 0-7, pas d égalité', () => {
    expect(validSets([[6, 4], [6, 3]])).toBe(true);
    expect(validSets([[6, 4]])).toBe(false);
    expect(validSets([])).toBe(false);
    expect(validSets([[6, 6], [6, 3]])).toBe(false);
    expect(validSets([[10, 4], [6, 3]])).toBe(false);
  });
  it('refuse deux manches partagées : personne n a gagné', () => {
    expect(validSets([[6, 4], [3, 6]])).toBe(false);
  });
  it('vainqueur au nombre de sets', () => {
    expect(winnerFromSets([[6, 4], [3, 6], [6, 2]])).toBe(1);
    expect(winnerFromSets([[4, 6], [3, 6]])).toBe(2);
  });

  // Le 3e set du padel se joue le plus souvent en jeu décisif (7 ou 10 points, 2 d'écart).
  it('accepte un jeu décisif en DERNIÈRE manche seulement', () => {
    expect(validSets([[3, 6], [7, 5], [10, 8]])).toBe(true);
    expect(validSets([[6, 4], [4, 6], [15, 13]])).toBe(true);
    expect(validSets([[10, 8], [6, 4]])).toBe(false);
  });
  // ⚠️ La bande 8-9 était exclue en supposant un décisif final toujours en 10 points. Un
  // décisif en 7 points se gagne à deux points d'écart : 8-6 et 9-7 sont légitimes.
  it('accepte un décisif final en 7 points gagné 9-7 ou 8-6', () => {
    expect(validSets([[6, 4], [4, 6], [9, 7]])).toBe(true);
    expect(validSets([[6, 4], [4, 6], [8, 6]])).toBe(true);
  });
  // ⚠️ 2026-08-16 : une manche ordinaire monte à 9 (le pavé va de 0 à 9). Ce qui reste refusé,
  // c'est un DÉCISIF ailleurs qu'en dernière manche.
  it('refuse un décisif absurde, et un décisif hors dernière manche', () => {
    expect(validSets([[6, 4], [4, 6], [40, 2]])).toBe(false);
    expect(validSets([[10, 8], [6, 4]])).toBe(false);
  });
  it('accepte 9 jeux dans une manche ordinaire', () => {
    expect(validSets([[9, 7], [6, 4]])).toBe(true);
  });
});

/**
 * `validSets` est le jumeau client de `validateMatchSets` (backend/src/services/rating/score.ts).
 * Deux copies d'une règle dérivent toujours : ce test LIT le fichier backend, sur le modèle de
 * `scoreFormat.test.ts`. Élargir une borne d'un seul côté fait échouer la suite.
 */
describe('alignement des bornes de score avec le backend', () => {
  it('porte exactement les mêmes bornes que le backend', () => {
    const src = fs.readFileSync(
      path.join(__dirname, '..', '..', '..', '..', 'backend', 'src', 'services', 'rating', 'score.ts'),
      'utf8',
    );
    const constante = (nom: string) => {
      const m = src.match(new RegExp(`export const ${nom} = (\\d+)`));
      expect(m).not.toBeNull();
      return Number(m![1]);
    };
    expect(constante('MAX_MATCH_SETS')).toBe(MAX_MATCH_SETS);
    expect(constante('MAX_GAMES_PER_SET')).toBe(MAX_GAMES_PER_SET);
    expect(constante('MIN_MATCH_SETS')).toBe(MIN_MATCH_SETS);
    expect(constante('MAX_LAST_SET_POINTS')).toBe(MAX_LAST_SET_POINTS);
  });

  // ⚠️ Le pavé est le TROISIÈME porteur de la règle, et cette garde ne couvrait que les deux
  // validateurs. Il ne doit jamais proposer une valeur que le serveur refuserait — et il a le
  // droit d'être plus court (il guide vers le courant, cf. `DECIDER_KEYPAD_MAX`).
  it('le pavé ne propose jamais au-delà de ce que le backend accepte', () => {
    const src = fs.readFileSync(
      path.join(__dirname, '..', '..', '..', '..', 'backend', 'src', 'services', 'rating', 'score.ts'),
      'utf8',
    );
    const m = src.match(/export const MAX_LAST_SET_POINTS = (\d+)/);
    expect(m).not.toBeNull();

    const grid = emptyGrid();
    expect(Math.max(...keypadValues(0, grid))).toBeLessThanOrEqual(Number(m![1]));
    grid[4] = 6; // 3e manche entamée → la 1re n'est plus la dernière
    expect(Math.max(...keypadValues(0, grid))).toBeLessThanOrEqual(Number(m![1]));
  });
});

const players = [
  { userId: 'u1', team: 2, firstName: 'Emil', lastName: 'Norvilede', isMe: true },
  { userId: 'u2', team: 2, firstName: 'Marie', lastName: 'Durand', isMe: false },
  { userId: 'u3', team: 1, firstName: 'Paul', lastName: 'Roy', isMe: false },
  { userId: 'u4', team: 1, firstName: 'Lea', lastName: 'Martin', isMe: false },
];

describe('splitTeams', () => {
  it('sépare partenaire (mon équipe sans moi) et adversaires', () => {
    const { partners, opponents } = splitTeams(players, 2);
    expect(partners.map((p) => p.userId)).toEqual(['u2']);
    expect(opponents.map((p) => p.userId).sort()).toEqual(['u3', 'u4']);
  });

  it('tolère une liste partielle (pas de partenaire)', () => {
    const { partners, opponents } = splitTeams([players[0], players[2]], 2);
    expect(partners).toEqual([]);
    expect(opponents.map((p) => p.userId)).toEqual(['u3']);
  });
});

describe('teamFirstNamesLabel', () => {
  it('joint les prénoms', () => {
    const all = [
      { firstName: 'Jean', lastName: 'Dupont' },
      { firstName: 'Adrien', lastName: 'Abonne' },
      { firstName: 'Karim', lastName: 'Benali' },
      { firstName: 'Lucas', lastName: 'Moreau' },
    ];
    expect(teamFirstNamesLabel([all[0], all[1]], all)).toBe('Jean & Adrien');
  });

  it('désambiguïse un prénom en double par l\'initiale du nom', () => {
    const all = [
      { firstName: 'Jean', lastName: 'Dupont' },
      { firstName: 'Jean', lastName: 'Moreau' },
      { firstName: 'Karim', lastName: 'Benali' },
      { firstName: 'Lea', lastName: 'Martin' },
    ];
    expect(teamFirstNamesLabel([all[0], all[2]], all)).toBe('Jean D. & Karim');
    expect(teamFirstNamesLabel([all[1], all[3]], all)).toBe('Jean M. & Lea');
  });

  it('ignore le pseudo et affiche toujours le prénom', () => {
    const all = [
      { firstName: 'Jean', lastName: 'Dupont', pseudo: 'padlo' },
      { firstName: 'Marie', lastName: 'Durand' },
    ];
    expect(teamFirstNamesLabel(all, all)).toBe('Jean & Marie');
  });

  it('un joueur avec pseudo compte dans la collision des prénoms', () => {
    const all = [
      { firstName: 'Jean', lastName: 'Dupont', pseudo: 'padlo' },
      { firstName: 'Jean', lastName: 'Moreau' },
    ];
    expect(teamFirstNamesLabel(all, all)).toBe('Jean D. & Jean M.');
  });
});

/**
 * T13 — une manche se GAGNE. Le plancher vit côté backend (`MIN_GAMES_TO_WIN_SET`) ; ce miroir
 * décide de ce qui est SAISISSABLE, et il doit dire exactement la même chose : plus strict ici,
 * un score légitime devient impossible à saisir ; plus laxiste, l'écran laisse enregistrer ce
 * que le serveur refusera.
 */
describe('une manche se gagne (plancher de jeux)', () => {
  it('refuse « 1-0 / 1-0 »', () => {
    expect(validSets([[1, 0], [1, 0]])).toBe(false);
  });

  it('accepte le format court en 4 jeux', () => {
    expect(validSets([[4, 2], [4, 1]])).toBe(true);
  });

  it('porte le même plancher que le backend', () => {
    const src = fs.readFileSync(
      path.join(__dirname, '..', '..', '..', '..', 'backend', 'src', 'services', 'rating', 'score.ts'),
      'utf8',
    );
    const m = src.match(/export const MIN_GAMES_TO_WIN_SET = (\d+)/);
    expect(m).not.toBeNull();
    expect(Number(m![1])).toBe(MIN_GAMES_TO_WIN_SET);
  });
});
