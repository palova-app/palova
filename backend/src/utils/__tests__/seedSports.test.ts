import fs from 'fs';
import path from 'path';
import { SPORTS, sportSeed } from '../seedSports';

describe('catalogue des sports', () => {
  it('porte le simulateur de golf, loué en entier, au mot « simulateur »', () => {
    const g = sportSeed('golf-sim');
    expect(g).toMatchObject({ name: 'Simulateur de golf', resourceNoun: 'simulateur', soldWhole: true, hasLighting: false });
    expect(g.defaultDurationsMin).toEqual([60, 120]);
  });

  it('les sports de raquette ne se louent PAS en entier (leur prix se partage)', () => {
    for (const s of SPORTS.filter((x) => x.key !== 'golf-sim')) expect(s.soldWhole).toBe(false);
  });

  it('la migration du simulateur insère exactement la ligne du catalogue', () => {
    const sql = fs.readFileSync(path.join(__dirname, '../../../prisma/migrations/20260928120000_add_golf_simulator/migration.sql'), 'utf8');
    expect(sql).toMatch(/'golf-sim'/);
    expect(sql).toMatch(/'Simulateur de golf'/);
    expect(sql).toMatch(/'simulateur'/);
    expect(sql).toMatch(/ON CONFLICT \("key"\) DO NOTHING/);
  });
});
