import fs from 'fs';
import path from 'path';
import {
  SCORE_FORMATS, SCORE_FORMAT_ORDER, FAMILY_ORDER, FAMILY_LABEL,
  setColumns, formatLabel, formatShort, decisiveHint, formatFor, restLabel,
} from '@/lib/tournament/scoreFormat';

describe('SCORE_FORMAT_ORDER', () => {
  it('liste les dix formats FFT dans un ordre stable', () => {
    expect(SCORE_FORMAT_ORDER).toEqual([
      'A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'D1', 'D2', 'E', 'F',
    ]);
  });

  it('a une entrée de registre pour chaque clé', () => {
    for (const k of SCORE_FORMAT_ORDER) expect(SCORE_FORMATS[k].key).toBe(k);
  });
});

describe('alignement avec le registre backend', () => {
  it('porte exactement les mêmes clés que le backend', () => {
    const src = fs.readFileSync(
      path.join(__dirname, '..', '..', '..', '..', 'backend', 'src', 'services', 'tournamentDraw', 'scoreFormat.ts'),
      'utf8',
    );
    const union = src.match(/export type ScoreFormatKey =([\s\S]*?);/);
    expect(union).not.toBeNull();
    const backendKeys = [...union![1].matchAll(/'([A-F][12]?)'/g)].map((m) => m[1]).sort();
    expect(backendKeys).toHaveLength(10);
    expect(Object.keys(SCORE_FORMATS).sort()).toEqual(backendKeys);
  });
});

describe('setColumns', () => {
  it('rend une colonne pour les formats à manche unique', () => {
    expect(setColumns('D1')).toEqual(['Set de 9']);
    expect(setColumns('E')).toEqual(['Super jeu']);
    expect(setColumns('F')).toEqual(['Set de 4']);
  });

  it('rend trois colonnes dont la décisive nommée', () => {
    expect(setColumns('B1')).toEqual(['Set 1', 'Set 2', 'Super TB']);
    expect(setColumns('C2')).toEqual(['Set 1', 'Set 2', 'Super TB']);
    expect(setColumns('A1')).toEqual(['Set 1', 'Set 2', 'Set 3']);
  });
});

describe('formatLabel / formatShort / decisiveHint', () => {
  it('rend le libellé long et tolère une clé inconnue en repliant sur le défaut', () => {
    expect(formatLabel('D1')).toBe('1 set de 9 jeux');
    expect(formatLabel('A2')).toBe('3 sets à 6 jeux avec point décisif');
    expect(formatLabel('BEST_OF_3' as never)).toBe('1 set de 9 jeux avec point décisif');
  });

  it('partage le libellé court entre les deux variantes d\'une famille', () => {
    expect(formatShort('B1')).toBe('2 sets + super TB');
    expect(formatShort('B2')).toBe('2 sets + super TB');
  });

  it('nomme la manche décisive quand il y en a une', () => {
    expect(decisiveHint('B1')).toBe('en 10 points');
    expect(decisiveHint('A1')).toBeNull();
  });
});

describe('formatFor', () => {
  it('combine famille et point décisif', () => {
    expect(formatFor('C', false)).toBe('C1');
    expect(formatFor('C', true)).toBe('C2');
  });

  it('avale le booléen sur E et F', () => {
    expect(formatFor('E', true)).toBe('E');
    expect(formatFor('F', false)).toBe('F');
  });
});

describe('FAMILY_ORDER / FAMILY_LABEL', () => {
  it('étiquette les six familles', () => {
    expect(FAMILY_ORDER).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
    for (const f of FAMILY_ORDER) expect(FAMILY_LABEL[f]).toBeTruthy();
    expect(FAMILY_LABEL.B).toBe('2 sets + super TB');
  });
});

describe('restLabel', () => {
  it('met les minutes en forme lisible', () => {
    expect(restLabel(15)).toBe('15 min');
    expect(restLabel(30)).toBe('30 min');
    expect(restLabel(60)).toBe('1 h');
    expect(restLabel(90)).toBe('1 h 30');
  });
});
