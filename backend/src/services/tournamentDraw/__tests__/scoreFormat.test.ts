import {
  SCORE_FORMATS, FAMILY_ORDER, DEFAULT_SCORE_FORMAT,
  formatFor, isScoreFormat, validateSets,
  type ScoreFormatKey,
} from '../scoreFormat';

const ALL = Object.keys(SCORE_FORMATS) as ScoreFormatKey[];

describe('SCORE_FORMATS', () => {
  it('décrit les dix formats FFT', () => {
    expect(ALL.sort()).toEqual(
      ['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'D1', 'D2', 'E', 'F'],
    );
  });

  it('donne autant de libellés de colonne que de manches maximum', () => {
    for (const spec of Object.values(SCORE_FORMATS)) {
      expect(spec.setLabels).toHaveLength(spec.maxSets);
      expect(spec.minSets).toBeLessThanOrEqual(spec.maxSets);
    }
  });

  it('porte un temps de repos réglementaire sur chaque format', () => {
    for (const spec of Object.values(SCORE_FORMATS)) {
      expect([90, 60, 30, 15]).toContain(spec.restMinutes);
    }
    expect(SCORE_FORMATS.A1.restMinutes).toBe(90);
    expect(SCORE_FORMATS.B1.restMinutes).toBe(60);
    expect(SCORE_FORMATS.C2.restMinutes).toBe(30);
    expect(SCORE_FORMATS.E.restMinutes).toBe(15);
  });

  it('impose le point décisif sur E et F, qui n\'ont pas de variante', () => {
    expect(SCORE_FORMATS.E.noAd).toBe(true);
    expect(SCORE_FORMATS.F.noAd).toBe(true);
  });

  it('oppose les variantes 1 et 2 sur le seul point décisif', () => {
    for (const f of ['A', 'B', 'C', 'D'] as const) {
      const one = SCORE_FORMATS[`${f}1` as ScoreFormatKey];
      const two = SCORE_FORMATS[`${f}2` as ScoreFormatKey];
      expect(one.noAd).toBe(false);
      expect(two.noAd).toBe(true);
      expect(two.minSets).toBe(one.minSets);
      expect(two.maxSets).toBe(one.maxSets);
      expect(two.setLabels).toEqual(one.setLabels);
      expect(two.gamesPerSet).toBe(one.gamesPerSet);
      expect(two.restMinutes).toBe(one.restMinutes);
    }
  });

  it('décrit les jeux par set, null pour le super jeu seul', () => {
    expect(SCORE_FORMATS.A1.gamesPerSet).toBe(6);
    expect(SCORE_FORMATS.C1.gamesPerSet).toBe(4);
    expect(SCORE_FORMATS.D1.gamesPerSet).toBe(9);
    expect(SCORE_FORMATS.F.gamesPerSet).toBe(4);
    expect(SCORE_FORMATS.E.gamesPerSet).toBeNull();
  });

  it('nomme la manche décisive des formats à super tie-break', () => {
    expect(SCORE_FORMATS.B1.setLabels[2]).toBe('Super TB');
    expect(SCORE_FORMATS.C1.setLabels[2]).toBe('Super TB');
    expect(SCORE_FORMATS.A1.setLabels[2]).toBe('Set 3');
    expect(SCORE_FORMATS.E.setLabels[0]).toBe('Super jeu');
  });

  it('rattache chaque format à sa famille et couvre FAMILY_ORDER', () => {
    for (const k of ALL) expect(SCORE_FORMATS[k].key).toBe(k);
    expect(FAMILY_ORDER).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
    for (const f of FAMILY_ORDER) {
      expect(ALL.filter((k) => SCORE_FORMATS[k].family === f).length).toBeGreaterThan(0);
    }
  });

  it('prend D2 par défaut — le set de 9 avec point décisif', () => {
    expect(DEFAULT_SCORE_FORMAT).toBe('D2');
  });
});

describe('formatFor', () => {
  it('combine famille et point décisif', () => {
    expect(formatFor('A', false)).toBe('A1');
    expect(formatFor('A', true)).toBe('A2');
    expect(formatFor('B', true)).toBe('B2');
    expect(formatFor('D', false)).toBe('D1');
  });

  it('avale le booléen sur les familles sans variante', () => {
    expect(formatFor('E', false)).toBe('E');
    expect(formatFor('E', true)).toBe('E');
    expect(formatFor('F', false)).toBe('F');
    expect(formatFor('F', true)).toBe('F');
  });

  it('ne produit que des clés du registre', () => {
    for (const f of FAMILY_ORDER) {
      for (const noAd of [true, false]) {
        expect(isScoreFormat(formatFor(f, noAd))).toBe(true);
      }
    }
  });
});

describe('isScoreFormat', () => {
  it('accepte une clé connue et refuse le reste', () => {
    expect(isScoreFormat('D1')).toBe(true);
    expect(isScoreFormat('E')).toBe(true);
    expect(isScoreFormat('BEST_OF_3')).toBe(false);
    expect(isScoreFormat('E1')).toBe(false);
    expect(isScoreFormat(null)).toBe(false);
  });
});

describe('validateSets', () => {
  it('accepte deux ou trois manches sur toutes les familles à 2 sets gagnants', () => {
    for (const k of ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as ScoreFormatKey[]) {
      expect(validateSets([[6, 3], [6, 4]], k)).toEqual([[6, 3], [6, 4]]);
      expect(validateSets([[6, 3], [4, 6], [6, 2]], k)).toEqual([[6, 3], [4, 6], [6, 2]]);
      expect(() => validateSets([[6, 3]], k)).toThrow('VALIDATION_ERROR');
    }
  });

  it('exige exactement une manche sur les formats à manche unique', () => {
    for (const k of ['D1', 'D2', 'E', 'F'] as ScoreFormatKey[]) {
      expect(validateSets([[9, 4]], k)).toEqual([[9, 4]]);
      expect(() => validateSets([[9, 4], [9, 7]], k)).toThrow('VALIDATION_ERROR');
    }
  });

  it('accepte le super tie-break comme troisième manche', () => {
    expect(validateSets([[6, 3], [4, 6], [10, 8]], 'B1')).toEqual([[6, 3], [4, 6], [10, 8]]);
    expect(validateSets([[4, 2], [2, 4], [12, 10]], 'C2')).toEqual([[4, 2], [2, 4], [12, 10]]);
  });

  it('reste permissive sur les jeux — un abandon à 3-1 passe', () => {
    expect(validateSets([[3, 1], [6, 0]], 'A1')).toEqual([[3, 1], [6, 0]]);
    expect(validateSets([[99, 0]], 'F')).toEqual([[99, 0]]);
  });

  it('refuse une manche nulle sur les dix formats', () => {
    for (const k of ALL) {
      const sets = SCORE_FORMATS[k].minSets === 1 ? [[6, 6]] : [[6, 6], [6, 4]];
      expect(() => validateSets(sets, k)).toThrow('VALIDATION_ERROR');
    }
  });

  it('refuse les valeurs hors bornes ou non entières', () => {
    expect(() => validateSets([[6, -1], [6, 4]], 'A1')).toThrow('VALIDATION_ERROR');
    expect(() => validateSets([[6, 100], [6, 4]], 'A1')).toThrow('VALIDATION_ERROR');
    expect(() => validateSets([[6, 1.5], [6, 4]], 'A1')).toThrow('VALIDATION_ERROR');
  });

  it('refuse une structure qui n\'est pas une liste de paires', () => {
    expect(() => validateSets('6-3', 'A1')).toThrow('VALIDATION_ERROR');
    expect(() => validateSets([[6, 3, 1], [6, 4]], 'A1')).toThrow('VALIDATION_ERROR');
  });

  it('refuse un format inconnu au lieu de lever une erreur brute', () => {
    expect(() => validateSets([[6, 3], [6, 4]], 'BEST_OF_3' as never)).toThrow('VALIDATION_ERROR');
  });
});
