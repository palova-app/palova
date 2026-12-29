import { RESOURCE_NOUNS, nounForms, resourceWord, resourcesHeading } from '../resourceNoun';

describe('registre des mots de ressource', () => {
  it('couvre les 6 mots autorisés', () => {
    expect([...RESOURCE_NOUNS]).toEqual(['terrain', 'court', 'table', 'piste', 'baie', 'simulateur']);
  });

  it('donne singulier, pluriel et genre', () => {
    expect(nounForms('simulateur')).toEqual({ one: 'simulateur', many: 'simulateurs', feminine: false });
    expect(nounForms('piste')).toEqual({ one: 'piste', many: 'pistes', feminine: true });
  });

  it('retombe sur « terrain » pour un mot inconnu ou absent', () => {
    expect(nounForms(undefined).one).toBe('terrain');
    expect(nounForms('bidule').one).toBe('terrain');
  });

  it('accorde au nombre et met la majuscule sur demande', () => {
    expect(resourceWord('simulateur', { count: 2 })).toBe('simulateurs');
    expect(resourceWord('simulateur', { capital: true })).toBe('Simulateur');
    expect(resourceWord('terrain', { count: 1, capital: true })).toBe('Terrain');
  });

  it('un titre qui mélange plusieurs sports énumère les mots distincts, au pluriel', () => {
    expect(resourcesHeading(['terrain', 'terrain'])).toBe('Terrains');
    expect(resourcesHeading(['terrain', 'simulateur', 'terrain'])).toBe('Terrains & simulateurs');
    expect(resourcesHeading([])).toBe('Terrains');
  });
});
