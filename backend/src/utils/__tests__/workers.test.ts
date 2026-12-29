import { nombreDeWorkers } from '../workers';

// Le multi-worker est une bascule, pas un défaut : rien ne doit changer pour qui ne la touche pas.
describe('nombreDeWorkers', () => {
  it('un seul process quand rien n’est demandé', () => {
    expect(nombreDeWorkers(undefined, 8)).toBe(1);
    expect(nombreDeWorkers('', 8)).toBe(1);
  });

  it('« auto » suit le nombre de cœurs', () => {
    expect(nombreDeWorkers('auto', 4)).toBe(4);
    expect(nombreDeWorkers('AUTO', 2)).toBe(2);
  });

  it('accepte un nombre explicite', () => {
    expect(nombreDeWorkers('2', 8)).toBe(2);
  });

  // Une faute de frappe dans une variable d'environnement ne doit pas décider de la topologie
  // du serveur : dans le doute, on reste sur le comportement d'aujourd'hui.
  it('retombe sur 1 devant une valeur illisible ou absurde', () => {
    expect(nombreDeWorkers('beaucoup', 8)).toBe(1);
    expect(nombreDeWorkers('0', 8)).toBe(1);
    expect(nombreDeWorkers('-3', 8)).toBe(1);
  });

  it('plafonne au double des cœurs (garde-fou contre un 64 posé par erreur)', () => {
    expect(nombreDeWorkers('64', 2)).toBe(4);
  });
});
