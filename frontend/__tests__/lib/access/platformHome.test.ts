import { visitorHomeFor } from '@/lib/access/platformHome';

describe('visitorHomeFor', () => {
  it('mène un visiteur sans session à la présentation', () => {
    expect(visitorHomeFor(null, '/', false)).toBe('/pour-les-clubs');
  });
  it('laisse l’accueil au joueur connecté, au site d’un club et aux autres pages', () => {
    expect(visitorHomeFor(null, '/', true)).toBeNull();
    expect(visitorHomeFor('demo', '/', false)).toBeNull();
    expect(visitorHomeFor(null, '/tarifs', false)).toBeNull();
  });
});
