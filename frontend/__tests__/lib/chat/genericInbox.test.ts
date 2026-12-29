import { isGenericInbox } from '../../../lib/chat/genericInbox';

describe('isGenericInbox', () => {
  it('reconnaît les boîtes d’accueil les plus courantes', () => {
    for (const email of [
      'contact@padel-altitude.fr', 'accueil@club.fr', 'info@club.fr', 'infos@club.fr',
      'secretariat@tc-modele.fr', 'bureau@club.fr', 'direction@club.fr', 'reception@club.fr',
      'club@padel-exemple.fr', 'tennis@ville.fr', 'padel@complexe.fr',
    ]) expect(isGenericInbox(email)).toBe(true);
  });

  it('coupe aux séparateurs — « contact.padel@ » est la même boîte', () => {
    expect(isGenericInbox('contact.padel@club.fr')).toBe(true);
    expect(isGenericInbox('info-club@club.fr')).toBe(true);
    expect(isGenericInbox('accueil_general@club.fr')).toBe(true);
  });

  it('ignore casse et accents', () => {
    expect(isGenericInbox('  Secrétariat@Club.FR ')).toBe(true);
    expect(isGenericInbox('ACCUEIL@club.fr')).toBe(true);
  });

  it('laisse tranquille une adresse nominative — c’est celle qu’on cherche', () => {
    expect(isGenericInbox('marc.dubois@club.fr')).toBe(false);
    expect(isGenericInbox('m.dubois@club.fr')).toBe(false);
    expect(isGenericInbox('president@club.fr')).toBe(false);
  });

  // ⚠️ Ce n'est pas une garde : rien ne doit être refusé sur une adresse illisible, on ne fait
  // qu'afficher une pastille. Le doute ne se signale pas.
  it('une adresse illisible ne porte aucun diagnostic', () => {
    expect(isGenericInbox('pas-une-adresse')).toBe(false);
    expect(isGenericInbox('')).toBe(false);
    expect(isGenericInbox('@club.fr')).toBe(false);
  });
});
