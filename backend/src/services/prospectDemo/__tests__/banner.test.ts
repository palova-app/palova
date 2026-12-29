import { demoBannerFor } from '../banner';

const ROW = { playerEmail: 'lucas.martin.00@demo.palova.fr' };

describe('demoBannerFor', () => {
  it('rend l’identifiant du joueur sur un club de démonstration', () => {
    expect(demoBannerFor('demo', ROW, 'joueur-motdepasse'))
      .toEqual({ playerEmail: 'lucas.martin.00@demo.palova.fr', password: 'joueur-motdepasse', managerView: true, viewer: null });
  });

  it('rend null sur un club ordinaire', () => {
    // ⚠️ Un mot de passe public sur le site d'un VRAI club serait le pire des accidents.
    expect(demoBannerFor('padel-arena-paris', ROW, 'joueur-motdepasse')).toBeNull();
  });

  it('rend null quand le mot de passe joueur n’est pas configuré', () => {
    // Sans `DEMO_PLAYER_PASSWORD`, les comptes joueurs portent encore celui du staff : annoncer
    // quoi que ce soit reviendrait à publier le mot de passe du gérant.
    expect(demoBannerFor('demo', ROW, undefined)).toBeNull();
  });

  it('rend null quand le club n’a pas de ligne DemoClub', () => {
    expect(demoBannerFor('demo-padel-du-lac', null, 'joueur-motdepasse')).toBeNull();
  });

  it('rend null quand le lecteur EST déjà le joueur vitrine d’une démo de prospect (casse ignorée)', () => {
    expect(demoBannerFor('demo-padel-du-lac', ROW, 'joueur-motdepasse', 'Lucas.Martin.00@demo.palova.fr')).toBeNull();
  });

  it('sur la démo générale, le joueur vitrine garde le chemin vers l’espace gérant', () => {
    expect(demoBannerFor('demo', ROW, 'joueur-motdepasse', 'Lucas.Martin.00@demo.palova.fr'))
      .toMatchObject({ managerView: true, viewer: 'player' });
  });

  it('dit qu’on visite côté gérant', () => {
    expect(demoBannerFor('demo', ROW, 'joueur-motdepasse', 'gerant.demo@demo.palova.fr', true)?.viewer).toBe('manager');
  });

  it('ne propose JAMAIS l’espace gérant sur la démo d’un club démarché', () => {
    expect(demoBannerFor('demo-padel-du-lac', ROW, 'joueur-motdepasse')?.managerView).toBe(false);
  });

  it('reste affiché pour un lecteur connecté sous un autre compte', () => {
    expect(demoBannerFor('demo', ROW, 'joueur-motdepasse', 'gerant.demo@demo.palova.fr'))
      .toEqual({ playerEmail: ROW.playerEmail, password: 'joueur-motdepasse', managerView: true, viewer: null });
  });
});
