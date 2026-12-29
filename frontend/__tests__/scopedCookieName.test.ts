import { scopedCookieName } from '../lib/access/roots';

// Un environnement dont la racine est elle-même un SOUS-DOMAINE (preprod.palova.fr) reçoit
// aussi les cookies posés sur la racine parente (.palova.fr, la prod) : deux `token` arrivent,
// le plus ancien est lu, et la connexion à la préprod « échoue » pour qui s'est déjà connecté
// en prod. Constaté le 2026-09-27. D'où un nom de cookie propre à ces environnements.
describe('scopedCookieName', () => {
  it('prod et domaines à deux étiquettes : le nom est inchangé', () => {
    expect(scopedCookieName('token', 'palova.fr')).toBe('token');
    expect(scopedCookieName('token', 'palova.app')).toBe('token');
  });

  it('dev (localhost) : le nom est inchangé', () => {
    expect(scopedCookieName('token', 'localhost')).toBe('token');
  });

  it('une racine qui est un sous-domaine (préprod) : nom suffixé par sa 1re étiquette', () => {
    expect(scopedCookieName('token', 'preprod.palova.fr')).toBe('token_preprod');
    expect(scopedCookieName('clubId', 'preprod.palova.fr')).toBe('clubId_preprod');
    expect(scopedCookieName('pv_invite', 'preprod.palova.fr')).toBe('pv_invite_preprod');
  });

  it('le suffixe ne garde que des caractères sûrs pour un nom de cookie', () => {
    expect(scopedCookieName('token', 'pré-prod.palova.fr')).toBe('token_preprod');
  });
});
