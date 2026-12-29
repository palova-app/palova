import { OPEN_PATHS, isOpenToEveryone } from '@/lib/access/openPaths';

describe('isOpenToEveryone', () => {
  it.each(['/pour-les-clubs', '/tarifs', '/contact', '/api/vitrine/demo'])('%s est ouvert', (p) => {
    expect(isOpenToEveryone(p)).toBe(true);
  });

  it('un sous-chemin d’une page ouverte est ouvert', () => {
    expect(isOpenToEveryone('/pour-les-clubs/')).toBe(true);
  });

  it.each(['/', '/admin', '/me/profile', '/reserver', '/pour-les-clubsX', '/tarifsx', '/login', '/clubs/new', '/api/vitrine'])(
    '%s reste fermé', (p) => { expect(isOpenToEveryone(p)).toBe(false); },
  );

  // ⚠️ La liste est COURTE et écrite en dur. Un ajout doit être une décision, pas un effet de
  // bord : ce test rougit à chaque entrée nouvelle, et c'est voulu.
  it('la liste n’a que ces quatre entrées', () => {
    expect([...OPEN_PATHS].sort()).toEqual(['/api/vitrine/demo', '/contact', '/pour-les-clubs', '/tarifs']);
  });
});
