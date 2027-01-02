import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFftCsv } from '../../../lib/tournament/fftRankingCsv';

const HEAD = 'sexe;rang;nom;prenom;nationalite;ligue;points;evolution;tournois;exporte_le';

describe('parseFftCsv', () => {
  it('sépare hommes et femmes et lit la date d’export', () => {
    const csv = '﻿' + [HEAD, "H;1;DUPONT;Paul;FRA;OCCITANIE;10;'=;2;2026-09-04", "F;1;MARTIN;Léa;FRA;BRETAGNE;5;'+3;1;2026-09-04"].join('\r\n');
    const r = parseFftCsv(csv);
    if ('error' in r) throw new Error(r.error);
    expect(r.exportedAt).toBe('2026-09-04');
    expect(r.MALE).toHaveLength(1);
    expect(r.MALE[0].evolution).toBe('=');
    expect(r.FEMALE[0]).toMatchObject({ rank: 1, lastName: 'MARTIN', firstName: 'Léa', evolution: '+3', rawName: 'MARTIN Léa' });
  });
  it('refuse un fichier sans les colonnes attendues', () => {
    expect(parseFftCsv('nom;prenom\nA;B')).toEqual({ error: 'COLUMNS' });
    expect(parseFftCsv('')).toEqual({ error: 'EMPTY' });
  });
  it('refuse une ligne illisible en nommant sa ligne de tableur', () => {
    expect(parseFftCsv([HEAD, '', 'H;x;A;B;FRA;X;1;=;1;2026-09-04'].join('\n'))).toEqual({ error: 'ROW', line: 3 });
  });
  it('lit l’exemple du guide d’installation', () => {
    const r = parseFftCsv(readFileSync(join(process.cwd(), '../docs/exemples/classement-fft.csv'), 'utf8'));
    if ('error' in r) throw new Error(r.error);
    expect([r.MALE.length, r.FEMALE.length, r.exportedAt]).toEqual([3, 2, '2026-12-01']);
  });
});
