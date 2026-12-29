import { writeFontconfigDir } from './utils/fonts';

/**
 * Pose `FONTCONFIG_PATH` AVANT que les workers Jest ne démarrent, pour que les tests de rendu
 * (cartes OG, icônes de club) voient la police Geist embarquée dans `assets/fonts`.
 *
 * ⚠️ C'est le SEUL moment qui marche : fontconfig s'initialise au chargement de sharp, donc une
 * variable posée depuis un test (ou depuis le code applicatif) arrive toujours trop tard. Les
 * workers sont des process enfants — ils héritent de cet environnement à leur création. ⚠️ Jest
 * lancé sur UN SEUL fichier tourne « in band », sans worker : la variable est alors posée mais
 * inopérante. C'est pourquoi le test de rendu de `utils/__tests__/fonts.test.ts` lance lui-même
 * un process enfant, au lieu de dépendre de ce réglage.
 * ⚠️ En production, rien de tout ça : c'est le `Dockerfile` qui installe les polices dans
 * `/usr/share/fonts`. Ce fichier ne sert qu'aux tests.
 */
export default async function globalSetup(): Promise<void> {
  process.env.FONTCONFIG_PATH = writeFontconfigDir();
  // Réchauffe le cache fontconfig (partagé par les workers via ce dossier) : sa construction
  // au premier rendu coûte plusieurs secondes et peut faire dépasser le timeout d'une suite qui
  // fabrique des images — vu une fois sur `icon.routes.test.ts`, non reproduit ensuite.
  try {
    // Import tardif, APRÈS la pose de la variable : c'est le chargement de sharp qui initialise
    // fontconfig.
    const sharp = (await import('sharp')).default;
    await sharp(Buffer.from('<svg width="8" height="8" xmlns="http://www.w3.org/2000/svg">'
      + '<text x="0" y="7" font-family="Geist" font-size="6">a</text></svg>')).png().toBuffer();
  } catch {
    /* le réchauffage est un confort, jamais une condition pour lancer les tests */
  }
}
