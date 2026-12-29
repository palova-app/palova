import { showsPlatformDoors } from '@/lib/access/platformDoors';

describe('showsPlatformDoors', () => {
  it('un club qui a coché le réglage renvoie vers Palova', () => {
    expect(showsPlatformDoors({ showPlatformLinks: true })).toBe(true);
  });

  it('un club qui l’a décoché ferme les portes', () => {
    expect(showsPlatformDoors({ showPlatformLinks: false })).toBe(false);
  });

  // ⚠️ LE test de ce fichier. Un payload partiel, un club pas encore chargé ou une fixture de
  // test qui ignore le champ doivent laisser les portes OUVERTES : fermer par défaut
  // amputerait des sites sans que rien ne l'explique, et casserait toutes les suites qui
  // montent le vrai ClubNav sans connaître ce champ.
  it('défaut OUVERT : champ absent, undefined, null', () => {
    expect(showsPlatformDoors({})).toBe(true);
    expect(showsPlatformDoors({ showPlatformLinks: undefined })).toBe(true);
    expect(showsPlatformDoors(undefined)).toBe(true);
    expect(showsPlatformDoors(null)).toBe(true);
  });
});
