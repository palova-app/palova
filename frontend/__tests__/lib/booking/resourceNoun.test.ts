import fs from 'fs';
import path from 'path';
import { RESOURCE_NOUNS, nounForms, resourceWord, resourcesHeading, thisResource, theResource, ofResource } from '@/lib/booking/resourceNoun';

describe('mots de ressource — miroir client', () => {
  it('accorde et nomme comme le backend', () => {
    expect(resourceWord('simulateur', { capital: true })).toBe('Simulateur');
    expect(resourcesHeading(['terrain', 'simulateur'])).toBe('Terrains & simulateurs');
  });
});

describe('alignement avec le registre backend', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', '..', 'backend', 'src', 'utils', 'resourceNoun.ts'), 'utf8');

  it('même liste de mots', () => {
    const m = src.match(/RESOURCE_NOUNS = \[([^\]]+)\]/);
    const backend = m![1].split(',').map((s) => s.trim().replace(/'/g, '')).filter(Boolean);
    expect([...RESOURCE_NOUNS]).toEqual(backend);
  });

  it('mêmes formes pour chaque mot', () => {
    for (const n of RESOURCE_NOUNS) {
      const f = nounForms(n);
      expect(src).toMatch(new RegExp(`${n}:\\s*\\{ one: '${f.one}',\\s*many: '${f.many}',\\s*feminine: ${f.feminine} \\}`));
    }
  });
});

describe('démonstratif accordé', () => {
  it('ce / cette selon le genre', () => {
    expect(thisResource('simulateur')).toBe('ce simulateur');
    expect(thisResource('piste')).toBe('cette piste');
    expect(thisResource(undefined)).toBe('ce terrain');
  });
});

describe('articles accordés', () => {
  it('le / la, du / de la', () => {
    expect(theResource('simulateur')).toBe('le simulateur');
    expect(theResource('piste')).toBe('la piste');
    expect(ofResource('terrain')).toBe('du terrain');
    expect(ofResource('table')).toBe('de la table');
  });
});
